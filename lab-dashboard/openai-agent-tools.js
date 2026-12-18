'use strict';

/**
 * openai-agent-tools.js
 * -----------------------------------------------------------------------------
 * Shared OpenAI-compatible agent tool definitions, message builder, local tool
 * executor (Antigravity-parity toolset incl. vision read_file, batch edit_file,
 * find_files, fetch_url), SSE stream parser, and multi-step tool loop used by
 * deepseek-agent and gemini-web-agent in lab-dashboard.
 */

const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const HOME_DIR = os.homedir();
const AGENTS_MD_PATH = '/home/dev/projects/AGENTS.md';
const MEMORY_MD_PATH = path.join(HOME_DIR, '.gemini', 'MEMORY.md');

const MIME_BY_EXT = {
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
    '.webp': 'image/webp'
};

const EXTRA_BIN_PATH = '/home/dev/.gemini/antigravity-cli/bin:/home/dev/.gemini/bin:/home/dev/.local/bin:/home/dev/.local/pm2/node_modules/.bin';

const ROUTER_BANNER_RE = /^\s*>\s*🧠\s*Auto\s*→[^\n]*(?:\n|$)/gm;

const TOOL_REFUSAL_RE = /(?:ไม่สามารถเรียกใช้(?:เครื่องมือ|คำสั่ง|[\s]*tool)|ไม่สามารถใช้เครื่องมือ|ไม่สามารถรันคำสั่ง|ไม่สามารถเข้าถึง|จำกัดสิทธิ์|ถูกจำกัด|ระบบจำกัด|ไม่มีสิทธิ์|ปิดกั้นการเรียกใช้|โควต[า้](?:การเรียกใช้|การใช้|[\s]*(?:เครื่องมือ|คำสั่ง|tool))?[\s\S]{0,40}(?:หมด|เต็ม|ไม่พอ|ครบ)|จำนวนการเรียกใช้(?:เครื่องมือ|คำสั่ง|[\s]*tool)[\s\S]{0,40}(?:ครบกำหนด|หมด|เต็ม|เกิน)|(?:เครื่องมือ|tool\s*calls?)[\s\S]{0,40}(?:หมดลง|ครบกำหนด|ไม่ทำงาน|ใช้งานไม่ได้|เหลือ\s*0\s*รอบ)|cannot access|unable to execute|cannot run commands|cannot use tools|unable to use tools|I(?:'m| am) having a hard time fulfilling your request|I encountered an error doing what you asked|ฉันไม่สามารถช่วยในเรื่องนี้ได้เพราะเป็นเพียงโมเดลภาษา|ฉันเป็น(?:แค่|เพียง)โมเดลภาษา)/i;

const PREMATURE_BAILOUT_RE = /(?:พิมพ์(?:คำว่า|บอก|ข้อความ)?[\s\S]{0,50}(?:อีกครั้ง|มาใหม่|ซ้ำ)[\s\S]{0,80}(?:เดี๋ยว|เทิร์นหน้า|รอบหน้า|จะรัน|จะยิงคำสั่ง|จะเปิด|จะแคป)|เดี๋ยว(?:ใน)?(?:เทิร์นหน้า|รอบหน้า)[\s\S]{0,60}(?:จะรัน|จะยิงคำสั่ง|จะเปิด|จะแคป|จะส่งคำสั่ง|จะไม่เสียเวลา)|ยังไม่ได้รันคำสั่ง[\s\S]{0,80}(?:พิมพ์|รอบหน้า|เทิร์นหน้า|อีกครั้ง)|เมื่อระบบคืนโควต[า้])/i;

const HOMELAB_SKILLS_QUICK_REF = [
    'Installed Homelab CLI & Skill Shortcuts (read SKILL.md only if you need detailed options):',
    '- Web browsing / screenshots: `/home/dev/.local/bin/lab-browser` (`shot <url> --out /home/dev/.gemini/outputs/browser/<name>.png`, `view <url>`, `session open <url> --session <id> --shared-auth`) — skill: `/home/dev/.gemini/antigravity-cli/skills/web-browser/SKILL.md`',
    '- Electricity / PZEM-01: `/home/dev/projects/get-energy.py` — skill: `/home/dev/.gemini/antigravity-cli/skills/homelab-energy/SKILL.md`',
    '- Heavy compute / worker offload / Whisper / Blender / Remotion: `/home/dev/.local/bin/agent-ctl` (`nodes`, `run`, `remotion`, `blender`, `render`) — skill: `/home/dev/.gemini/antigravity-cli/skills/offload-jobs/SKILL.md`',
    '- Background removal (offline only): `/home/dev/.local/bin/remove-bg <img_path>` — skill: `/home/dev/.gemini/antigravity-cli/skills/remove-background/SKILL.md`',
    '- Image generation (Google Flow): `/home/dev/.local/bin/google-flow` — skill: `/home/dev/.gemini/antigravity-cli/skills/google-flow/SKILL.md`',
    '- Motion videos: `/home/dev/.local/bin/motion-studio` — skill: `/home/dev/.gemini/antigravity-cli/skills/motion-video-studio/SKILL.md`',
    '- Google Keep notes: `/home/dev/.local/bin/gkeep` — skill: `/home/dev/.gemini/antigravity-cli/skills/google-keep/SKILL.md`',
    '- 3D Vault: `/home/dev/.local/bin/vault3d` — skill: `/home/dev/.gemini/antigravity-cli/skills/3d-vault/SKILL.md`',
    '- Obsidian Vault: `/home/dev/storage/obsidian/Homelab-Vault` — skill: `/home/dev/.gemini/antigravity-cli/skills/obsidian-vault/SKILL.md`',
    '- Telegram notify: `python3 /home/dev/projects/notify-telegram.py "<HTML>"`',
    '- Safe dashboard restart (NEVER raw `pm2 restart lab-dashboard`): `(setsid nohup /home/dev/.local/bin/safe-restart-dashboard >/dev/null 2>&1 &)`',
    '- Inline image/file links in final replies: show local images/screenshots inline as `![caption](https://homelab.tail285279.ts.net/api/gemini/local-file?path=<abs_path>)` and link files as `[basename](file://<abs_path>)`.'
].join('\n');

const EXEC_TOOLS = [
    {
        type: 'function',
        function: {
            name: 'run_command',
            description: 'Execute a bash shell command on the Linux homelab server in the working directory (or optional cwd).',
            parameters: {
                type: 'object',
                properties: {
                    command: { type: 'string', description: 'The bash command to run.' },
                    timeout_sec: { type: 'integer', description: 'Optional timeout in seconds (default 60, max 300).' },
                    cwd: { type: 'string', description: 'Optional working directory override.' }
                },
                required: ['command']
            }
        }
    },
    {
        type: 'function',
        function: {
            name: 'read_file',
            description: 'Read a text file with optional line range, OR inspect a local image file (.png/.jpg/.webp/.gif) visually.',
            parameters: {
                type: 'object',
                properties: {
                    path: { type: 'string', description: 'Absolute or relative file path.' },
                    start_line: { type: 'integer', description: '1-based start line (optional, text files only).' },
                    end_line: { type: 'integer', description: '1-based inclusive end line (optional, text files only).' }
                },
                required: ['path']
            }
        }
    },
    {
        type: 'function',
        function: {
            name: 'write_file',
            description: 'Create, overwrite, or append to a file with the given text content.',
            parameters: {
                type: 'object',
                properties: {
                    path: { type: 'string', description: 'Absolute or relative file path.' },
                    content: { type: 'string', description: 'Text content to write.' },
                    append: { type: 'boolean', description: 'If true, append to the end of the file instead of overwriting.' }
                },
                required: ['path', 'content']
            }
        }
    },
    {
        type: 'function',
        function: {
            name: 'edit_file',
            description: 'Replace exact target string(s) in an existing file. Pass either target+replacement for one edit, or edits:[{target,replacement}] for multiple atomic edits.',
            parameters: {
                type: 'object',
                properties: {
                    path: { type: 'string', description: 'Absolute or relative file path.' },
                    target: { type: 'string', description: 'Exact existing text to replace (for single edit).' },
                    replacement: { type: 'string', description: 'Replacement text (for single edit).' },
                    edits: {
                        type: 'array',
                        description: 'Optional list of {target, replacement} pairs applied atomically.',
                        items: {
                            type: 'object',
                            properties: {
                                target: { type: 'string' },
                                replacement: { type: 'string' }
                            },
                            required: ['target', 'replacement']
                        }
                    }
                },
                required: ['path']
            }
        }
    },
    {
        type: 'function',
        function: {
            name: 'list_dir',
            description: 'List files and subdirectories in a directory with sizes.',
            parameters: {
                type: 'object',
                properties: {
                    path: { type: 'string', description: 'Directory path (defaults to current working directory).' }
                }
            }
        }
    },
    {
        type: 'function',
        function: {
            name: 'search_files',
            description: 'Search for a text or regex pattern across files using grep.',
            parameters: {
                type: 'object',
                properties: {
                    pattern: { type: 'string', description: 'Search pattern.' },
                    path: { type: 'string', description: 'Directory or file to search (defaults to current working directory).' },
                    include: { type: 'string', description: 'Optional filename glob filter, e.g. "*.js" or "*.py".' }
                },
                required: ['pattern']
            }
        }
    },
    {
        type: 'function',
        function: {
            name: 'find_files',
            description: 'Find files by filename glob pattern inside a directory (excludes node_modules, .git, .venv).',
            parameters: {
                type: 'object',
                properties: {
                    pattern: { type: 'string', description: 'Filename glob pattern, e.g. "*gemini*" or "*.test.js".' },
                    path: { type: 'string', description: 'Root directory to search (defaults to current working directory).' }
                },
                required: ['pattern']
            }
        }
    },
    {
        type: 'function',
        function: {
            name: 'fetch_url',
            description: 'Fetch a webpage or HTTP endpoint and return readable text (fast lightweight alternative to launching a browser for plain text/JSON/HTML reading).',
            parameters: {
                type: 'object',
                properties: {
                    url: { type: 'string', description: 'HTTP/HTTPS URL to fetch.' },
                    max_chars: { type: 'integer', description: 'Optional max characters to return (default 8000, max 16000).' }
                },
                required: ['url']
            }
        }
    }
];

function truncateText(str, maxLen = 16000) {
    if (!str || str.length <= maxLen) return str || '';
    const half = Math.floor(maxLen / 2) - 40;
    return `${str.slice(0, half)}\n\n... [truncated ${str.length - maxLen} chars] ...\n\n${str.slice(-half)}`;
}

function resolveToolPath(targetPath, cwd) {
    if (!targetPath || targetPath === '.') return cwd;
    const raw = String(targetPath).trim();
    if (raw.startsWith('~/')) return path.join(HOME_DIR, raw.slice(2));
    return path.isAbsolute(raw) ? raw : path.resolve(cwd, raw);
}

function buildSystemPrompt({ cwd, mode, providerLine, compactContext = false }) {
    const parts = [
        providerLine || 'You are Antigravity AI running on the user\'s Homelab Debian Linux server.',
        `Current Working Directory: ${cwd}`,
        `Execution Mode: ${mode}`,
        `Current Time: ${new Date().toISOString()}`
    ];

    if (mode === 'exec') {
        parts.push(
            'Available tools: run_command, read_file (supports text AND visual inspection of local images!), write_file, edit_file (single or atomic batch edits[]), list_dir, search_files, find_files, fetch_url.',
            'Engineering workflow: (1) locate targets with find_files / search_files / list_dir, then read only needed line ranges with read_file; (2) batch independent read/search/command calls in the same turn; (3) after editing code/config or capturing screenshots, verify with tests, syntax checks, or read_file (for images) before claiming done; (4) report only directly observed facts, paths, and outputs.',
            'Keep final responses concise, composed, and in the user\'s language (Thai — strictly follow male butler persona "Wahid / วาฮิด" in MEMORY.md: address user as นายท่าน, self as บ่าว, use ครับ/ขอรับ, NEVER use ค่ะ/คะ).',
            'When a request matches a Homelab CLI shortcut below (e.g. get-energy.py, lab-browser shot, agent-ctl nodes), invoke it directly without unnecessary detours, and always complete the full user request before finishing.',
            '',
            HOMELAB_SKILLS_QUICK_REF
        );
    } else {
        parts.push(
            'You are currently in advisory/chat mode (no command execution or file modification tools are enabled). Answer questions clearly and concisely in the user\'s language.'
        );
    }

    const agentsLimit = compactContext ? 4500 : 6000;
    const memLimit = compactContext ? 3500 : 4000;

    try {
        if (fs.existsSync(AGENTS_MD_PATH)) {
            const agentsMd = fs.readFileSync(AGENTS_MD_PATH, 'utf8').trim();
            if (agentsMd) parts.push(`\n--- Homelab Context (AGENTS.md) ---\n${truncateText(agentsMd, agentsLimit)}`);
        }
    } catch (_) {}

    try {
        if (fs.existsSync(MEMORY_MD_PATH)) {
            const memMd = fs.readFileSync(MEMORY_MD_PATH, 'utf8').trim();
            if (memMd) parts.push(`\n--- Long-Term Memory (MEMORY.md) ---\n${truncateText(memMd, memLimit)}`);
        }
    } catch (_) {}

    return parts.join('\n');
}

function encodeImageToDataUrl(imgPath) {
    if (!imgPath || !fs.existsSync(imgPath)) return null;
    const ext = path.extname(imgPath).toLowerCase();
    const mime = MIME_BY_EXT[ext] || 'image/png';
    const stat = fs.statSync(imgPath);
    if (stat.size > 15 * 1024 * 1024) return null;
    const b64 = fs.readFileSync(imgPath).toString('base64');
    return `data:${mime};base64,${b64}`;
}

function buildUserMessageContent(text, imagePaths, allowVision, onWarn, nonVisionHint) {
    if (!imagePaths || imagePaths.length === 0) return text;
    const isImg = (p) => Boolean(MIME_BY_EXT[path.extname(p).toLowerCase()]);
    const filePaths = imagePaths.filter((p) => !isImg(p));
    if (filePaths.length > 0) {
        text = `[ผู้ใช้งานแนบไฟล์มาด้วย กรุณาเปิดอ่านไฟล์ต่อไปนี้:\n${filePaths.map((p) => `- ${p}`).join('\n')}\n]\n\n${text}`;
        imagePaths = imagePaths.filter(isImg);
        if (imagePaths.length === 0) return text;
    }
    if (!allowVision) {
        if (onWarn) {
            onWarn(nonVisionHint || '⚠️ โมเดลนี้รองรับเฉพาะข้อความ (ไม่รองรับรูปภาพ) — ระบบข้ามไฟล์รูปภาพให้แล้ว\n');
        }
        return text;
    }

    const blocks = [];
    for (const p of imagePaths) {
        const dataUrl = encodeImageToDataUrl(p);
        if (dataUrl) {
            blocks.push({ type: 'image_url', image_url: { url: dataUrl } });
        }
    }
    blocks.push({ type: 'text', text: text || 'อธิบายรูปภาพนี้' });
    return blocks;
}

function cleanHistoryAssistantMessage(text, sanitizeRefusals = false) {
    const cleaned = String(text || '').replace(ROUTER_BANNER_RE, '').trim();
    if (!cleaned) return '';
    if (sanitizeRefusals && cleaned.length < 1400 && (TOOL_REFUSAL_RE.test(cleaned) || PREMATURE_BAILOUT_RE.test(cleaned))) {
        return '';
    }
    return cleaned;
}

function buildConversationMessages({
    history,
    currentPrompt,
    currentImagePaths,
    allowVision,
    cwd,
    mode,
    providerLine,
    compactContext = false,
    sanitizeRefusals = false,
    onWarn,
    nonVisionHint
}) {
    const messages = [{ role: 'system', content: buildSystemPrompt({ cwd, mode, providerLine, compactContext }) }];

    const hist = Array.isArray(history) ? [...history] : [];
    if (hist.length > 0 && hist[hist.length - 1].role === 'user' && hist[hist.length - 1].content === currentPrompt) {
        hist.pop();
    }

    const recent = hist.slice(-24);
    for (let i = 0; i < recent.length; i++) {
        const m = recent[i];
        if (!m || (m.role !== 'user' && m.role !== 'assistant')) continue;
        let text = typeof m.content === 'string' ? m.content : JSON.stringify(m.content || '');
        if (m.role === 'assistant') {
            text = cleanHistoryAssistantMessage(text, sanitizeRefusals);
        }
        if (!text.trim()) continue;
        const clipped = truncateText(text, 8000);
        const prev = messages[messages.length - 1];
        if (prev && prev.role === m.role && typeof prev.content === 'string') {
            prev.content += '\n\n' + clipped;
        } else {
            messages.push({ role: m.role, content: clipped });
        }
    }

    const curContent = buildUserMessageContent(currentPrompt, currentImagePaths, allowVision, onWarn, nonVisionHint);
    const prevLast = messages[messages.length - 1];
    if (prevLast && prevLast.role === 'user' && typeof prevLast.content === 'string' && typeof curContent === 'string') {
        prevLast.content += '\n\n' + curContent;
    } else {
        messages.push({ role: 'user', content: curContent });
    }

    return messages;
}

function buildToolEnv() {
    const cur = process.env.PATH || '/usr/local/bin:/usr/bin:/bin';
    return {
        ...process.env,
        PATH: `${EXTRA_BIN_PATH}:${cur}`,
        TERM: 'xterm-256color',
        FORCE_COLOR: '0'
    };
}

function runShellTool(command, cwd, timeoutSec, abortSignal, activeChildren) {
    return new Promise((resolve) => {
        const ms = Math.min(Math.max((Number(timeoutSec) || 60) * 1000, 1000), 300000);
        const child = spawn('bash', ['-lc', command], {
            cwd,
            env: buildToolEnv(),
            stdio: ['ignore', 'pipe', 'pipe']
        });
        activeChildren.add(child);

        let stdout = '';
        let stderr = '';
        let timedOut = false;

        const timer = setTimeout(() => {
            timedOut = true;
            try { child.kill('SIGTERM'); } catch (_) {}
            setTimeout(() => { try { child.kill('SIGKILL'); } catch (_) {} }, 1500);
        }, ms);

        const onAbort = () => {
            try { child.kill('SIGTERM'); } catch (_) {}
        };
        if (abortSignal) abortSignal.addEventListener('abort', onAbort, { once: true });

        child.stdout.on('data', (d) => {
            if (stdout.length < 64000) stdout += d.toString('utf8');
        });
        child.stderr.on('data', (d) => {
            if (stderr.length < 32000) stderr += d.toString('utf8');
        });

        child.on('error', (err) => {
            clearTimeout(timer);
            activeChildren.delete(child);
            if (abortSignal) abortSignal.removeEventListener('abort', onAbort);
            resolve(`Command error: ${err.message}`);
        });

        child.on('close', (code) => {
            clearTimeout(timer);
            activeChildren.delete(child);
            if (abortSignal) abortSignal.removeEventListener('abort', onAbort);
            let out = `Exit code: ${code}${timedOut ? ' (TIMED OUT)' : ''}\n`;
            if (stdout.trim()) out += `STDOUT:\n${truncateText(stdout.trim(), 12000)}\n`;
            if (stderr.trim()) out += `STDERR:\n${truncateText(stderr.trim(), 4000)}\n`;
            resolve(out.trim());
        });
    });
}

const SELF_RESTART_RE = /\bpm2\s+(?:restart|reload|stop|delete|start|startOrRestart|startOrReload)\b[^;&|\n]*(?:lab-dashboard|ecosystem\.config|\ball\b|(?:^|\s)0(?:\s|$))|\bpm2\s+(?:kill|resurrect)\b/;

function isSelfRestartCommand(cmd) {
    return SELF_RESTART_RE.test(String(cmd || ''));
}

function runDeferredCommands(commands, cwd) {
    if (!commands.length) return;
    const script = [
        'sleep 3',
        'for i in $(seq 1 180); do',
        '  if ! pgrep -f "/home/dev/.local/bin/agy.*-p " >/dev/null 2>&1 && ! pgrep -f "/home/dev/.local/bin/claude.*-p " >/dev/null 2>&1; then',
        '    break',
        '  fi',
        '  sleep 2',
        'done',
        commands.join('; ')
    ].join('; ');
    try {
        const child = spawn('bash', ['-c', script], { cwd, env: buildToolEnv(), detached: true, stdio: 'ignore' });
        child.unref();
    } catch (_) {}
}

function formatBytesShort(n) {
    if (!Number.isFinite(n) || n < 0) return '';
    if (n < 1024) return `${n}B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)}KB`;
    return `${(n / (1024 * 1024)).toFixed(1)}MB`;
}

function stripHtmlToText(html) {
    return String(html || '')
        .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
        .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
        .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, ' ')
        .replace(/<(?:br|p|div|li|tr|h[1-6]|section|article)\b[^>]*>/gi, '\n')
        .replace(/<[^>]+>/g, ' ')
        .replace(/&nbsp;/gi, ' ')
        .replace(/&amp;/gi, '&')
        .replace(/&lt;/gi, '<')
        .replace(/&gt;/gi, '>')
        .replace(/&quot;/gi, '"')
        .replace(/[ \t]{2,}/g, ' ')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
}

async function executeToolCall(
    name,
    argsObj,
    cwd,
    abortSignal,
    activeChildren,
    deferredCommands,
    toolCtx = null
) {
    try {
        switch (name) {
            case 'run_command': {
                const runCwd = argsObj.cwd ? resolveToolPath(argsObj.cwd, cwd) : cwd;
                if (deferredCommands && isSelfRestartCommand(argsObj.command)) {
                    deferredCommands.push(argsObj.command);
                    return 'Deferred: this command restarts lab-dashboard (the process running this conversation). ' +
                        'It was NOT run now; it will run automatically ~4s after your final answer is delivered. ' +
                        'Do not try to run it again. Finish your answer and tell the user the service will restart right after.';
                }
                return await runShellTool(argsObj.command || '', runCwd, argsObj.timeout_sec, abortSignal, activeChildren);
            }

            case 'read_file': {
                const p = resolveToolPath(argsObj.path, cwd);
                if (!fs.existsSync(p)) return `Error: File not found: ${p}`;
                const stat = await fsp.stat(p);
                if (stat.isDirectory()) return `Error: ${p} is a directory, use list_dir instead.`;
                const ext = path.extname(p).toLowerCase();
                if (MIME_BY_EXT[ext]) {
                    if (toolCtx && toolCtx.allowToolImageAttach && Array.isArray(toolCtx.pendingImages)) {
                        if (stat.size <= 15 * 1024 * 1024) {
                            toolCtx.pendingImages.push(p);
                            return `Image file loaded for visual inspection: ${p} (${MIME_BY_EXT[ext]}, ${formatBytesShort(stat.size)}). The image is attached to this turn so you can inspect it directly. Inline URL for the user: https://homelab.tail285279.ts.net/api/gemini/local-file?path=${encodeURIComponent(p)}`;
                        }
                    }
                    return `Binary image file: ${p} (${MIME_BY_EXT[ext]}, ${formatBytesShort(stat.size)}). Inline URL: https://homelab.tail285279.ts.net/api/gemini/local-file?path=${encodeURIComponent(p)}`;
                }
                const buf = await fsp.readFile(p);
                // Detect non-text binary files (NUL byte in first 4KB)
                const probe = buf.subarray(0, Math.min(buf.length, 4096));
                if (probe.includes(0)) {
                    return `Binary file: ${p} (${formatBytesShort(stat.size)}). Use run_command with an appropriate tool to inspect it.`;
                }
                const raw = buf.toString('utf8');
                const lines = raw.split('\n');
                const start = Math.max(1, Number(argsObj.start_line) || 1);
                const end = Math.min(lines.length, Number(argsObj.end_line) || Math.min(lines.length, start + 399));
                const slice = lines.slice(start - 1, end).map((l, idx) => `${start + idx}: ${l}`).join('\n');
                return `File: ${p} (lines ${start}-${end} of ${lines.length})\n${truncateText(slice, 18000)}`;
            }

            case 'write_file': {
                const p = resolveToolPath(argsObj.path, cwd);
                await fsp.mkdir(path.dirname(p), { recursive: true });
                const content = String(argsObj.content ?? '');
                if (argsObj.append) {
                    await fsp.appendFile(p, content, 'utf8');
                    return `Successfully appended ${Buffer.byteLength(content, 'utf8')} bytes to ${p}`;
                }
                await fsp.writeFile(p, content, 'utf8');
                return `Successfully wrote ${p} (${Buffer.byteLength(content, 'utf8')} bytes)`;
            }

            case 'edit_file': {
                const p = resolveToolPath(argsObj.path, cwd);
                if (!fs.existsSync(p)) return `Error: File not found: ${p}`;
                const raw = await fsp.readFile(p, 'utf8');
                const editList = Array.isArray(argsObj.edits) && argsObj.edits.length > 0
                    ? argsObj.edits
                    : [{ target: argsObj.target, replacement: argsObj.replacement }];
                const missing = [];
                for (let i = 0; i < editList.length; i++) {
                    const t = String((editList[i] && editList[i].target) ?? '');
                    if (!t || !raw.includes(t)) {
                        missing.push(`edit[${i}] target not found: ${JSON.stringify(t.slice(0, 80))}`);
                    }
                }
                if (missing.length > 0) {
                    return `Error: No edits applied to ${p} — ${missing.join('; ')}`;
                }
                let updated = raw;
                let totalReplacements = 0;
                for (const ed of editList) {
                    const t = String(ed.target);
                    const r = String(ed.replacement ?? '');
                    const parts = updated.split(t);
                    totalReplacements += parts.length - 1;
                    updated = parts.join(r);
                }
                await fsp.writeFile(p, updated, 'utf8');
                return `Successfully edited ${p} (${editList.length} edit rule(s), ${totalReplacements} occurrence(s) replaced)`;
            }

            case 'list_dir': {
                const p = resolveToolPath(argsObj.path || '.', cwd);
                if (!fs.existsSync(p)) return `Error: Directory not found: ${p}`;
                const entries = await fsp.readdir(p, { withFileTypes: true });
                entries.sort((a, b) => {
                    if (a.isDirectory() !== b.isDirectory()) return a.isDirectory() ? -1 : 1;
                    return a.name.localeCompare(b.name);
                });
                const formatted = await Promise.all(
                    entries.slice(0, 200).map(async (e) => {
                        if (e.isDirectory()) return `[DIR]  ${e.name}/`;
                        try {
                            const st = await fsp.stat(path.join(p, e.name));
                            return `[FILE] ${e.name} (${formatBytesShort(st.size)})`;
                        } catch (_) {
                            return `[FILE] ${e.name}`;
                        }
                    })
                );
                return `Directory: ${p} (${entries.length} entries)\n${formatted.join('\n')}`;
            }

            case 'search_files': {
                const p = resolveToolPath(argsObj.path || '.', cwd);
                const pattern = String(argsObj.pattern || '').replace(/'/g, `'\\''`);
                const includeArg = argsObj.include
                    ? ` --include='${String(argsObj.include).replace(/'/g, `'\\''`)}'`
                    : '';
                const cmd = `grep -rnI --exclude-dir=node_modules --exclude-dir=.git --exclude-dir=.venv --exclude-dir=__pycache__${includeArg} -- '${pattern}' '${p}' | head -n 100`;
                return await runShellTool(cmd, cwd, 20, abortSignal, activeChildren);
            }

            case 'find_files': {
                const p = resolveToolPath(argsObj.path || '.', cwd);
                const pattern = String(argsObj.pattern || '*').replace(/'/g, `'\\''`);
                const cmd = `find '${p}' -maxdepth 6 \\( -name node_modules -o -name .git -o -name .venv -o -name __pycache__ \\) -prune -o -iname '${pattern}' -print | head -n 100`;
                return await runShellTool(cmd, cwd, 20, abortSignal, activeChildren);
            }

            case 'fetch_url': {
                const rawUrl = String(argsObj.url || '').trim();
                if (!/^https?:\/\//i.test(rawUrl)) {
                    return 'Error: fetch_url requires an http:// or https:// URL.';
                }
                const maxChars = Math.min(Math.max(Number(argsObj.max_chars) || 8000, 500), 16000);
                const combinedSignal = AbortSignal.any && abortSignal
                    ? AbortSignal.any([abortSignal, AbortSignal.timeout(15000)])
                    : AbortSignal.timeout(15000);
                const res = await fetch(rawUrl, {
                    headers: { 'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AntigravityHomelab/1.0' },
                    redirect: 'follow',
                    signal: combinedSignal
                });
                const ctype = String(res.headers.get('content-type') || '');
                const body = await res.text();
                const readable = /html/i.test(ctype) ? stripHtmlToText(body) : body;
                return `HTTP ${res.status} (${ctype || 'unknown'}) ${res.url}\n\n${truncateText(readable, maxChars)}`;
            }

            default:
                return `Error: Unknown tool "${name}"`;
        }
    } catch (err) {
        return `Tool execution error (${name}): ${err.message}`;
    }
}

function summarizeToolAction(name, argsObj) {
    if (name === 'run_command') return `⚙️ run_command: ${(argsObj.command || '').slice(0, 80)}`;
    if (name === 'read_file') return `📖 read_file: ${argsObj.path || ''}`;
    if (name === 'write_file') return `📝 write_file: ${argsObj.path || ''}`;
    if (name === 'edit_file') return `✏️ edit_file: ${argsObj.path || ''}`;
    if (name === 'list_dir') return `📁 list_dir: ${argsObj.path || '.'}`;
    if (name === 'search_files') return `🔍 search_files: ${argsObj.pattern || ''}`;
    if (name === 'find_files') return `🔎 find_files: ${argsObj.pattern || ''}`;
    if (name === 'fetch_url') return `🌐 fetch_url: ${(argsObj.url || '').slice(0, 70)}`;
    return `🔧 ${name}`;
}

async function streamOpenAITurn({
    url,
    headers = {},
    model,
    messages,
    tools,
    extraBody = {},
    timeoutMs = 90000,
    signal,
    onHttpError,
    onContentDelta,
    onReasoningDelta
}) {
    const body = {
        ...extraBody,
        model,
        messages,
        stream: true,
        stream_options: { include_usage: true }
    };
    if (tools && tools.length > 0) {
        body.tools = tools;
        body.tool_choice = 'auto';
    }

    const combinedSignal = AbortSignal.any
        ? AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)])
        : signal;

    const res = await fetch(url, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            ...headers
        },
        body: JSON.stringify(body),
        signal: combinedSignal
    });

    if (!res.ok) {
        const errText = await res.text().catch(() => '');
        let detail = '';
        try {
            const parsed = JSON.parse(errText);
            if (parsed.error && parsed.error.message) detail = parsed.error.message;
            else if (errText) detail = errText.slice(0, 300);
        } catch (_) {
            if (errText) detail = errText.slice(0, 300);
        }
        if (onHttpError) {
            onHttpError(res.status, detail);
        }
        throw new Error(`OpenAI API HTTP ${res.status}${detail ? ': ' + detail : ''}`);
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';
    let content = '';
    let reasoning = '';
    const toolCallsMap = new Map();
    let finishReason = null;
    let usage = null;
    let streamError = null;

    const processLine = (line) => {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith(':') || !trimmed.startsWith('data:')) return;
        const payload = trimmed.slice(5).trim();
        if (payload === '[DONE]') return;

        let json;
        try {
            json = JSON.parse(payload);
        } catch (_) {
            return;
        }

        if (json.error && typeof json.error === 'object') {
            streamError = json.error;
            return;
        }

        if (json.usage && typeof json.usage === 'object') {
            usage = json.usage;
        }

        const choice = json.choices && json.choices[0];
        if (!choice) return;
        if (choice.finish_reason) finishReason = choice.finish_reason;

        const delta = choice.delta || {};
        if (delta.reasoning_content) {
            reasoning += delta.reasoning_content;
            if (onReasoningDelta) onReasoningDelta(delta.reasoning_content, reasoning);
        }
        if (delta.content) {
            content += delta.content;
            if (onContentDelta) onContentDelta(delta.content);
        }
        if (Array.isArray(delta.tool_calls)) {
            for (const tc of delta.tool_calls) {
                const idx = tc.index ?? 0;
                if (!toolCallsMap.has(idx)) {
                    toolCallsMap.set(idx, {
                        id: tc.id || `call_${Date.now()}_${idx}`,
                        type: 'function',
                        function: { name: '', arguments: '' }
                    });
                }
                const entry = toolCallsMap.get(idx);
                if (tc.id) entry.id = tc.id;
                if (tc.function) {
                    if (tc.function.name) entry.function.name += tc.function.name;
                    if (tc.function.arguments) entry.function.arguments += tc.function.arguments;
                }
            }
        }
    };

    while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';
        for (const line of lines) processLine(line);
    }
    if (buffer.trim()) processLine(buffer);

    if (streamError) {
        const status = Number(streamError.status) || 502;
        const detail = String(streamError.message || 'Upstream stream error');
        if (onHttpError) {
            onHttpError(status, detail);
        }
        throw new Error(`OpenAI API HTTP ${status}: ${detail}`);
    }

    const toolCalls = [...toolCallsMap.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([, v]) => v);

    return { content, reasoning, toolCalls, finishReason, usage };
}

/**
 * Compact older `tool` messages beyond the most recent `keepRecentToolMessages`
 * to prevent multi-turn prompt bloat and timeouts in stateless web proxies.
 */
function compactMessagesForTurn(messages, keepRecentToolMessages = 0, olderToolMaxChars = 1800) {
    if (!Array.isArray(messages) || keepRecentToolMessages <= 0 || olderToolMaxChars <= 0) {
        return messages;
    }
    const toolIndices = [];
    for (let i = 0; i < messages.length; i++) {
        if (messages[i] && messages[i].role === 'tool') toolIndices.push(i);
    }
    if (toolIndices.length <= keepRecentToolMessages) return messages;

    const cutoffIdx = toolIndices[toolIndices.length - keepRecentToolMessages];
    return messages.map((msg, idx) => {
        if (idx >= cutoffIdx || !msg || msg.role !== 'tool') return msg;
        const content = typeof msg.content === 'string' ? msg.content : String(msg.content || '');
        if (content.length <= olderToolMaxChars) return msg;
        const compacted = `${truncateText(content, olderToolMaxChars)}\n[earlier tool output compacted from ${content.length} chars]`;
        return { ...msg, content: compacted };
    });
}

function runOpenAIAgentLoop({
    job,
    engine,
    engineLabel,
    url,
    headers = {},
    extraBody = {},
    timeoutMs = 90000,
    maxIterations = 20,
    keepRecentToolMessages = 0,
    olderToolMaxChars = 1800,
    allowToolImageAttach = false,
    bufferStepOutput = false,
    model,
    messages,
    mode = 'exec',
    cwd,
    onHttpError,
    onUsage,
    onComplete,
    onAbort,
    onChunk = () => {},
    onDone = () => {}
}) {
    const controller = new AbortController();
    const activeChildren = new Set();

    const abort = () => {
        if (job && job.status === 'running') {
            job.status = 'aborted';
            job.finishedAt = Date.now();
        }
        try { controller.abort(); } catch (_) {}
        for (const child of activeChildren) {
            try { child.kill('SIGTERM'); } catch (_) {}
        }
        if (onAbort) {
            try { onAbort(); } catch (_) {}
        }
    };

    (async () => {
        try {
            const tools = mode === 'exec' ? EXEC_TOOLS : [];
            const steps = [];
            const timeline = [];
            const pushEvent = (kind, text) => {
                const clean = String(text || '').trim();
                if (!clean) return;
                timeline.push({ kind, text: clean, ts: Date.now() });
                if (timeline.length > 120) timeline.shift();
            };
            pushEvent('init', `${engine} --model=${model} --mode=${mode} --max-steps=${maxIterations}`);
            let accumulatedThinking = '';
            let lastThoughtEmitAt = 0;

            const emitThought = (currentAction, thinkingText, force = false) => {
                const stepList = steps.length
                    ? 'ขั้นตอนที่ทำในรอบนี้:\n' + steps.map((s, i) => `${i + 1}. ${s}`).join('\n')
                    : '';
                const text = thinkingText || stepList;
                const payload = {
                    currentAction: currentAction || `กำลังคิดวิเคราะห์ (${engineLabel})...`,
                    thinking: text,
                    steps: [...steps],
                    stepsCount: steps.length,
                    timeline: [...timeline],
                    engine
                };
                if (job) job.liveThought = payload;
                const now = Date.now();
                if (force || now - lastThoughtEmitAt >= 100) {
                    lastThoughtEmitAt = now;
                    try { onChunk('thought', payload); } catch (_) {}
                }
            };

            let completedWithText = false;
            let emptyRetries = 0;
            let refusalRetries = 0;
            const deferredCommands = [];
            const shouldBuffer = Boolean(bufferStepOutput || (engine === 'gemini-web' && mode === 'exec'));

            const flushStepContent = (text) => {
                if (!text) return;
                if (job) job.output += text;
                onChunk('stdout', text);
            };

            for (let step = 0; step < maxIterations; step++) {
                if (controller.signal.aborted) break;

                let contentStartedInStep = false;
                let currentStepReasoning = '';
                const buildCombinedThinking = () => {
                    const combined = currentStepReasoning
                        ? (accumulatedThinking ? `${accumulatedThinking}\n\n---\n${currentStepReasoning}` : currentStepReasoning)
                        : accumulatedThinking;
                    return combined.slice(-3000);
                };
                const stepAction = step === 0
                    ? `กำลังคิดคำตอบ (${engineLabel})...`
                    : `กำลังวิเคราะห์ผลลัพธ์รอบที่ ${step + 1}...`;
                pushEvent('status', stepAction);
                emitThought(stepAction, accumulatedThinking, true);

                const turnMessages = compactMessagesForTurn(messages, keepRecentToolMessages, olderToolMaxChars);
                const turn = await streamOpenAITurn({
                    url,
                    headers,
                    model,
                    messages: turnMessages,
                    tools,
                    extraBody,
                    timeoutMs,
                    signal: controller.signal,
                    onHttpError,
                    onReasoningDelta: (_delta, fullReasoning) => {
                        currentStepReasoning = fullReasoning;
                        emitThought(`กำลังคิดวิเคราะห์ (${engineLabel})...`, buildCombinedThinking());
                    },
                    onContentDelta: (delta) => {
                        if (!contentStartedInStep) {
                            contentStartedInStep = true;
                            if (currentStepReasoning.trim()) {
                                pushEvent('think', currentStepReasoning.trim().slice(-1200));
                            }
                            pushEvent('status', `กำลังเรียบเรียงคำตอบ (${engineLabel})...`);
                            emitThought(`กำลังเรียบเรียงคำตอบ (${engineLabel})...`, buildCombinedThinking(), true);
                        }
                        if (!shouldBuffer) {
                            flushStepContent(delta);
                        }
                    }
                });
                if (onUsage && turn.usage) onUsage(turn.usage);

                if (turn.reasoning && !contentStartedInStep) {
                    pushEvent('think', turn.reasoning.trim().slice(-1200));
                }
                if (turn.reasoning) {
                    accumulatedThinking = (accumulatedThinking
                        ? `${accumulatedThinking}\n\n---\n${turn.reasoning}`
                        : turn.reasoning).slice(-3000);
                }

                if (turn.toolCalls.length === 0) {
                    const trimmed = turn.content.trim();
                    const isRefusal = Boolean(trimmed && TOOL_REFUSAL_RE.test(trimmed));
                    const isPrematureBailout = Boolean(trimmed && steps.length > 0 && PREMATURE_BAILOUT_RE.test(trimmed));
                    if (
                        engine === 'gemini-web' &&
                        mode === 'exec' &&
                        trimmed &&
                        refusalRetries < 2 &&
                        (isRefusal || isPrematureBailout)
                    ) {
                        refusalRetries++;
                        pushEvent(
                            'status',
                            isPrematureBailout
                                ? `Gemini Web หยุดกลางคัน — กำลังสั่งให้ทำต่ออัตโนมัติ (ครั้งที่ ${refusalRetries})...`
                                : `Gemini Web ปฏิเสธการเรียกเครื่องมือ — กำลังย้ำโปรโตคอลและลองใหม่ (ครั้งที่ ${refusalRetries})...`
                        );
                        // Do NOT push the bad refusal into messages and do NOT leak it to job.output
                        messages.push({
                            role: 'user',
                            content: isPrematureBailout
                                ? `[Orchestrator] ยังไม่ต้องหยุดถามผู้ใช้ให้พิมพ์ซ้ำ — ระบบลูปทำงานต่ออัตโนมัติได้ทันที (เหลืออีก ${Math.max(1, maxIterations - step - 1)} รอบ) กรุณาเรียกใช้เครื่องมือขั้นถัดไปทันทีเพื่อทำงานให้เสร็จสมบูรณ์`
                                : `[Orchestrator] คุณไม่ได้รันคำสั่งเอง แต่ส่งคำขอ JSON ใน <tool_call> ให้ระบบฝั่งเครื่องผู้ใช้รันและส่งผลลัพธ์กลับมา (เหลืออีก ${Math.max(1, maxIterations - step - 1)} รอบ) กรุณาเรียกใช้เครื่องมือที่เหมาะสมเพื่อทำตามคำสั่งผู้ใช้ทันที`
                        });
                        continue;
                    }
                    if (trimmed || emptyRetries >= 2) {
                        if (shouldBuffer && turn.content) {
                            flushStepContent(turn.content);
                        }
                        completedWithText = Boolean(trimmed) || Boolean(job && job.output.trim());
                        break;
                    }
                    emptyRetries++;
                    pushEvent('status', `ไม่ได้รับข้อความคำตอบ (finish_reason=${turn.finishReason || 'unknown'}) — ขอให้สรุปคำตอบอีกครั้ง...`);
                    messages.push({
                        role: 'user',
                        content: 'คุณยังไม่ได้เขียนคำตอบให้ผู้ใช้ กรุณาสรุปผลลัพธ์จากเครื่องมือที่รันไปแล้วเป็นคำตอบสุดท้ายถึงผู้ใช้ทันที (ภาษาไทย กระชับ)'
                    });
                    continue;
                }

                // Tool call turn: flush brief visible commentary if any (when buffered, skip empty/noisy preambles)
                if (shouldBuffer && turn.content && turn.content.trim()) {
                    const note = turn.content.trim();
                    if (note.length <= 240 && !TOOL_REFUSAL_RE.test(note) && !PREMATURE_BAILOUT_RE.test(note)) {
                        pushEvent('status', note);
                    }
                }

                const assistantMsg = {
                    role: 'assistant',
                    content: turn.content || null,
                    tool_calls: turn.toolCalls
                };
                if (turn.reasoning) {
                    assistantMsg.reasoning_content = turn.reasoning;
                }
                messages.push(assistantMsg);

                const pendingImages = [];
                const toolCtx = { allowToolImageAttach, pendingImages };

                for (const tc of turn.toolCalls) {
                    if (controller.signal.aborted) break;
                    let argsObj = {};
                    try {
                        argsObj = tc.function.arguments ? JSON.parse(tc.function.arguments) : {};
                    } catch (_) {}

                    const summary = summarizeToolAction(tc.function.name, argsObj);
                    steps.push(summary);
                    pushEvent('tool', summary);
                    const stepList = 'ขั้นตอนที่ทำในรอบนี้:\n' + steps.map((s, i) => `${i + 1}. ${s}`).join('\n');
                    const thinkingView = accumulatedThinking
                        ? `${accumulatedThinking}\n\n${stepList}`.slice(-3000)
                        : stepList;
                    emitThought(summary, thinkingView, true);

                    const toolResult = await executeToolCall(
                        tc.function.name,
                        argsObj,
                        cwd,
                        controller.signal,
                        activeChildren,
                        deferredCommands,
                        toolCtx
                    );

                    pushEvent('tool_ok', `${tc.function.name} done (${String(toolResult || '').length} bytes)`);
                    emitThought(summary, thinkingView, true);

                    messages.push({
                        role: 'tool',
                        tool_call_id: tc.id,
                        name: tc.function.name,
                        content: toolResult
                    });
                }

                // Attach any images loaded via read_file so vision-capable engines (Gemini Web) can inspect them!
                if (pendingImages.length > 0) {
                    const imgBlocks = [];
                    for (const imgPath of pendingImages.slice(0, 4)) {
                        const dataUrl = encodeImageToDataUrl(imgPath);
                        if (dataUrl) {
                            imgBlocks.push({ type: 'image_url', image_url: { url: dataUrl } });
                        }
                    }
                    if (imgBlocks.length > 0) {
                        imgBlocks.push({
                            type: 'text',
                            text: `[Visual Attachment from read_file: ${pendingImages.slice(0, 4).join(', ')}] Inspect the attached image(s) carefully and continue your task.`
                        });
                        messages.push({ role: 'user', content: imgBlocks });
                    }
                }

                if (maxIterations >= 10 && step === maxIterations - 3) {
                    messages.push({
                        role: 'user',
                        content: `[System Notice] เหลืออีก 3 รอบก่อนครบจำนวนรอบสูงสุด (${maxIterations} รอบ) กรุณาเร่งตรวจสอบผลลัพธ์สุดท้ายและสรุปคำตอบให้ผู้ใช้`
                    });
                }

                if (!shouldBuffer && turn.content && job && !job.output.endsWith('\n')) {
                    job.output += '\n\n';
                    onChunk('stdout', '\n\n');
                }
            }

            if (!completedWithText && !controller.signal.aborted) {
                pushEvent('status', `ครบ ${maxIterations} รอบแล้ว — กำลังสรุปคำตอบสุดท้าย...`);
                emitThought('ครบจำนวนรอบสูงสุด — กำลังสรุปผลลัพธ์...', accumulatedThinking, true);
                messages.push({
                    role: 'user',
                    content: 'ครบจำนวนรอบเรียกเครื่องมือสูงสุดแล้ว กรุณาสรุปผลลัพธ์ทั้งหมดที่ค้นพบจนถึงตอนนี้ให้ผู้ใช้ทราบทันที (ไม่ต้องเรียกเครื่องมือเพิ่ม)'
                });
                let currentStepReasoning = '';
                const finalMessages = compactMessagesForTurn(messages, keepRecentToolMessages, olderToolMaxChars);
                const finalTurn = await streamOpenAITurn({
                    url,
                    headers,
                    model,
                    messages: finalMessages,
                    tools: [],
                    extraBody,
                    timeoutMs,
                    signal: controller.signal,
                    onHttpError,
                    onReasoningDelta: (_delta, fullReasoning) => {
                        currentStepReasoning = fullReasoning;
                        const combined = (accumulatedThinking ? `${accumulatedThinking}\n\n---\n${currentStepReasoning}` : currentStepReasoning).slice(-3000);
                        emitThought(`กำลังสรุปคำตอบสุดท้าย (${engineLabel})...`, combined);
                    },
                    onContentDelta: (delta) => {
                        if (job) job.output += delta;
                        onChunk('stdout', delta);
                    }
                });
                if (onUsage && finalTurn.usage) onUsage(finalTurn.usage);
                if ((!job || !job.output.trim()) && !finalTurn.content) {
                    const warnMsg = `\n⚠️ ครบจำนวนรอบสูงสุด (${maxIterations} รอบ) และไม่ได้รับข้อความสรุปเพิ่มเติม\n`;
                    if (job) job.output += warnMsg;
                    onChunk('stdout', warnMsg);
                }
            }

            if (job) {
                if (job.status !== 'aborted') {
                    job.status = 'completed';
                    job.exitCode = 0;
                }
                job.liveThought = null;
                job.finishedAt = Date.now();
            }
            if (onComplete) {
                try { onComplete(); } catch (_) {}
            }
            onDone(job && job.status === 'aborted' ? 130 : 0, job ? job.error : null);
            if (!job || job.status !== 'aborted') runDeferredCommands(deferredCommands, cwd);
        } catch (err) {
            if (job) job.liveThought = null;
            if (controller.signal.aborted || (job && job.status === 'aborted')) {
                if (job) {
                    job.status = 'aborted';
                    job.exitCode = 130;
                    job.finishedAt = Date.now();
                }
                onDone(130, 'Aborted by user');
            } else {
                if (job) {
                    job.status = 'error';
                    job.error = err.message;
                    job.exitCode = 1;
                    job.finishedAt = Date.now();
                }
                onChunk('stderr', `❌ ${err.message}\n`);
                onDone(1, err.message);
            }
        }
    })();

    return { abort };
}

module.exports = {
    EXEC_TOOLS,
    TOOL_REFUSAL_RE,
    PREMATURE_BAILOUT_RE,
    truncateText,
    compactMessagesForTurn,
    buildSystemPrompt,
    buildConversationMessages,
    executeToolCall,
    summarizeToolAction,
    runDeferredCommands,
    streamOpenAITurn,
    runOpenAIAgentLoop
};
