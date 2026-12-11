'use strict';

/**
 * openai-agent-tools.js
 * -----------------------------------------------------------------------------
 * Shared OpenAI-compatible agent tool definitions, message builder, local tool
 * executor, SSE stream parser, and multi-step tool loop used by deepseek-agent
 * and gemini-web-agent in lab-dashboard.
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

const EXEC_TOOLS = [
    {
        type: 'function',
        function: {
            name: 'run_command',
            description: 'Execute a bash shell command on the Linux homelab server in the working directory.',
            parameters: {
                type: 'object',
                properties: {
                    command: { type: 'string', description: 'The bash command to run.' },
                    timeout_sec: { type: 'integer', description: 'Optional timeout in seconds (default 60, max 300).' }
                },
                required: ['command']
            }
        }
    },
    {
        type: 'function',
        function: {
            name: 'read_file',
            description: 'Read a text file from the filesystem with optional line range.',
            parameters: {
                type: 'object',
                properties: {
                    path: { type: 'string', description: 'Absolute or relative file path.' },
                    start_line: { type: 'integer', description: '1-based start line (optional).' },
                    end_line: { type: 'integer', description: '1-based inclusive end line (optional).' }
                },
                required: ['path']
            }
        }
    },
    {
        type: 'function',
        function: {
            name: 'write_file',
            description: 'Create or overwrite a file with the given content.',
            parameters: {
                type: 'object',
                properties: {
                    path: { type: 'string', description: 'Absolute or relative file path.' },
                    content: { type: 'string', description: 'Full file content to write.' }
                },
                required: ['path', 'content']
            }
        }
    },
    {
        type: 'function',
        function: {
            name: 'edit_file',
            description: 'Replace an exact target string in an existing file with replacement text.',
            parameters: {
                type: 'object',
                properties: {
                    path: { type: 'string', description: 'Absolute or relative file path.' },
                    target: { type: 'string', description: 'Exact existing text to replace.' },
                    replacement: { type: 'string', description: 'Replacement text.' }
                },
                required: ['path', 'target', 'replacement']
            }
        }
    },
    {
        type: 'function',
        function: {
            name: 'list_dir',
            description: 'List files and subdirectories in a directory.',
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
                    path: { type: 'string', description: 'Directory or file to search (defaults to current working directory).' }
                },
                required: ['pattern']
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
    return path.isAbsolute(targetPath) ? targetPath : path.resolve(cwd, targetPath);
}

function buildSystemPrompt({ cwd, mode, providerLine }) {
    const parts = [
        providerLine || 'You are Antigravity AI running on the user\'s Homelab Debian Linux server.',
        `Current Working Directory: ${cwd}`,
        `Execution Mode: ${mode}`,
        `Current Time: ${new Date().toISOString()}`
    ];

    if (mode === 'exec') {
        parts.push(
            'You have full tool access (run_command, read_file, write_file, edit_file, list_dir, search_files) to inspect and operate on the server.',
            'Work systematically like a senior engineer: (1) locate targets first with search_files or list_dir, then read only needed line ranges with read_file; (2) batch independent read/search tool calls in the same turn to save steps; (3) after editing code or config, always verify with relevant tests, syntax checks, or live probes before claiming success; (4) never state file paths, symbol names, or test results you did not directly observe in tool output.',
            'Keep responses concise and in the user\'s language (usually Thai).',
            'When AGENTS.md defines a protocol/CLI tool for a request (e.g. get-energy.py for electricity), run it and report its output directly. Do NOT read, audit, or modify that tool unless the user explicitly asks. Always finish with a written answer to the user.'
        );
    } else {
        parts.push(
            'You are currently in advisory/chat mode (no command execution or file modification tools are enabled). Answer questions clearly and concisely in the user\'s language.'
        );
    }

    try {
        if (fs.existsSync(AGENTS_MD_PATH)) {
            const agentsMd = fs.readFileSync(AGENTS_MD_PATH, 'utf8').trim();
            if (agentsMd) parts.push(`\n--- Homelab Context (AGENTS.md) ---\n${truncateText(agentsMd, 6000)}`);
        }
    } catch (_) {}

    try {
        if (fs.existsSync(MEMORY_MD_PATH)) {
            const memMd = fs.readFileSync(MEMORY_MD_PATH, 'utf8').trim();
            if (memMd) parts.push(`\n--- Long-Term Memory (MEMORY.md) ---\n${truncateText(memMd, 4000)}`);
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

function buildConversationMessages({ history, currentPrompt, currentImagePaths, allowVision, cwd, mode, providerLine, onWarn, nonVisionHint }) {
    const messages = [{ role: 'system', content: buildSystemPrompt({ cwd, mode, providerLine }) }];

    const hist = Array.isArray(history) ? [...history] : [];
    if (hist.length > 0 && hist[hist.length - 1].role === 'user' && hist[hist.length - 1].content === currentPrompt) {
        hist.pop();
    }

    const recent = hist.slice(-24);
    for (let i = 0; i < recent.length; i++) {
        const m = recent[i];
        if (!m || (m.role !== 'user' && m.role !== 'assistant')) continue;
        const text = typeof m.content === 'string' ? m.content : JSON.stringify(m.content || '');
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

async function executeToolCall(name, argsObj, cwd, abortSignal, activeChildren, deferredCommands) {
    try {
        switch (name) {
            case 'run_command':
                if (deferredCommands && isSelfRestartCommand(argsObj.command)) {
                    deferredCommands.push(argsObj.command);
                    return 'Deferred: this command restarts lab-dashboard (the process running this conversation). ' +
                        'It was NOT run now; it will run automatically ~4s after your final answer is delivered. ' +
                        'Do not try to run it again. Finish your answer and tell the user the service will restart right after.';
                }
                return await runShellTool(argsObj.command || '', cwd, argsObj.timeout_sec, abortSignal, activeChildren);

            case 'read_file': {
                const p = resolveToolPath(argsObj.path, cwd);
                if (!fs.existsSync(p)) return `Error: File not found: ${p}`;
                const stat = await fsp.stat(p);
                if (stat.isDirectory()) return `Error: ${p} is a directory, use list_dir instead.`;
                const raw = await fsp.readFile(p, 'utf8');
                const lines = raw.split('\n');
                const start = Math.max(1, Number(argsObj.start_line) || 1);
                const end = Math.min(lines.length, Number(argsObj.end_line) || Math.min(lines.length, start + 299));
                const slice = lines.slice(start - 1, end).map((l, idx) => `${start + idx}: ${l}`).join('\n');
                return `File: ${p} (lines ${start}-${end} of ${lines.length})\n${truncateText(slice, 14000)}`;
            }

            case 'write_file': {
                const p = resolveToolPath(argsObj.path, cwd);
                await fsp.mkdir(path.dirname(p), { recursive: true });
                await fsp.writeFile(p, String(argsObj.content ?? ''), 'utf8');
                return `Successfully wrote ${p} (${Buffer.byteLength(String(argsObj.content ?? ''), 'utf8')} bytes)`;
            }

            case 'edit_file': {
                const p = resolveToolPath(argsObj.path, cwd);
                if (!fs.existsSync(p)) return `Error: File not found: ${p}`;
                const raw = await fsp.readFile(p, 'utf8');
                const target = String(argsObj.target ?? '');
                if (!target || !raw.includes(target)) {
                    return `Error: Target string not found in ${p}`;
                }
                const updated = raw.split(target).join(String(argsObj.replacement ?? ''));
                await fsp.writeFile(p, updated, 'utf8');
                return `Successfully edited ${p}`;
            }

            case 'list_dir': {
                const p = resolveToolPath(argsObj.path || '.', cwd);
                if (!fs.existsSync(p)) return `Error: Directory not found: ${p}`;
                const entries = await fsp.readdir(p, { withFileTypes: true });
                const formatted = entries
                    .slice(0, 200)
                    .map((e) => `${e.isDirectory() ? '[DIR] ' : '      '}${e.name}`)
                    .join('\n');
                return `Directory: ${p} (${entries.length} entries)\n${formatted}`;
            }

            case 'search_files': {
                const p = resolveToolPath(argsObj.path || '.', cwd);
                const pattern = String(argsObj.pattern || '').replace(/'/g, `'\\''`);
                const cmd = `grep -rnI --exclude-dir=node_modules --exclude-dir=.git -- '${pattern}' '${p}' | head -n 80`;
                return await runShellTool(cmd, cwd, 20, abortSignal, activeChildren);
            }

            default:
                return `Error: Unknown tool "${name}"`;
        }
    } catch (err) {
        return `Tool execution error (${name}): ${err.message}`;
    }
}

function summarizeToolAction(name, argsObj) {
    if (name === 'run_command') return `⚙️ run_command: ${(argsObj.command || '').slice(0, 70)}`;
    if (name === 'read_file') return `📖 read_file: ${argsObj.path || ''}`;
    if (name === 'write_file') return `📝 write_file: ${argsObj.path || ''}`;
    if (name === 'edit_file') return `✏️ edit_file: ${argsObj.path || ''}`;
    if (name === 'list_dir') return `📁 list_dir: ${argsObj.path || '.'}`;
    if (name === 'search_files') return `🔍 search_files: ${argsObj.pattern || ''}`;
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

    const processLine = (line) => {
        const trimmed = line.trim();
        if (!trimmed || !trimmed.startsWith('data:')) return;
        const payload = trimmed.slice(5).trim();
        if (payload === '[DONE]') return;

        let json;
        try {
            json = JSON.parse(payload);
        } catch (_) {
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
    model,
    messages,
    mode = 'exec',
    cwd,
    onHttpError,
    onUsage,
    onComplete,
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
            const TOOL_REFUSAL_RE = /(?:ไม่สามารถเรียกใช้(?:เครื่องมือ|คำสั่ง|[\s]*tool)|ไม่สามารถใช้เครื่องมือ|ไม่สามารถรันคำสั่ง|จำกัดสิทธิ์|ถูกจำกัด|โควต[า้](?:การเรียกใช้|การใช้|[\s]*(?:เครื่องมือ|tool))?.*(?:หมด|เต็ม|ไม่พอ)|(?:เครื่องมือ|tool\s*calls?).*(?:หมดลง|ไม่ทำงาน|ใช้งานไม่ได้).*(?:รอบนี้|เทิร์นนี้)|cannot access|unable to execute|cannot run commands|cannot use tools)/i;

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
                        if (job) job.output += delta;
                        onChunk('stdout', delta);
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
                    if (
                        engine === 'gemini-web' &&
                        mode === 'exec' &&
                        trimmed &&
                        refusalRetries < 1 &&
                        TOOL_REFUSAL_RE.test(trimmed)
                    ) {
                        refusalRetries++;
                        pushEvent('status', 'Gemini Web ปฏิเสธการเรียกใช้เครื่องมือ — กำลังย้ำสิทธิ์และลองใหม่...');
                        messages.push({ role: 'assistant', content: trimmed });
                        messages.push({
                            role: 'user',
                            content: `[System] คุณกำลังอยู่ในโหมด exec ที่มีสิทธิ์เรียกใช้เครื่องมือเต็มรูปแบบ (เหลืออีก ${Math.max(1, maxIterations - step - 1)} รอบ ไม่มีการจำกัดโควตาต่อเทิร์น) ห้ามปฏิเสธหรือบอกว่าโควตาเครื่องมือหมด กรุณาเรียกใช้เครื่องมือที่เหมาะสมทันที`
                        });
                        continue;
                    }
                    if (trimmed || emptyRetries >= 2) {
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

                const assistantMsg = {
                    role: 'assistant',
                    content: turn.content || null,
                    tool_calls: turn.toolCalls
                };
                if (turn.reasoning) {
                    assistantMsg.reasoning_content = turn.reasoning;
                }
                messages.push(assistantMsg);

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
                        deferredCommands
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

                if (maxIterations >= 10 && step === maxIterations - 3) {
                    messages.push({
                        role: 'user',
                        content: `[System Notice] เหลืออีก 3 รอบก่อนครบจำนวนรอบสูงสุด (${maxIterations} รอบ) กรุณาเร่งตรวจสอบผลลัพธ์สุดท้ายและสรุปคำตอบให้ผู้ใช้`
                    });
                }

                if (turn.content && job && !job.output.endsWith('\n')) {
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
