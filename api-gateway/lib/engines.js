'use strict';
/**
 * Engine adapters:
 *   - agy           : Google Antigravity CLI (bubblewrap sandbox)
 *   - claude        : Claude Code CLI (bubblewrap sandbox)
 *   - deepseek      : DeepSeek HTTP API (ผ่าน runOpenAICompat)
 *   - openai-compat : Dynamic OpenAI-Compatible Upstreams (Gemini Web Proxy, Ollama, OpenRouter, Groq, OpenAI, vLLM ฯลฯ)
 *
 * ความปลอดภัย (สำคัญที่สุด): agy/claude เป็น agent ที่สั่ง shell ได้ จึงรันแบบ "ตอบข้อความอย่างเดียว"
 *   1. bubblewrap sandbox: เห็นแค่ /usr /etc, HOME แยก (ไม่มี CLAUDE.md/GEMINI.md/skills/MCP), โฟลเดอร์งานว่าง
 *      — มองไม่เห็น /home/dev, projects, .env, ฐานข้อมูล ฯลฯ
 *   2. agy: deny ทุก tool ผ่าน --settings (รวม wildcard *(*) กัน tool ใหม่ในอนาคต) · claude: --tools "" --safe-mode --strict-mcp-config
 *   3. ถ้ามี tool ใดถูกเรียก (ทันทีที่เห็น ไม่ต้องรอ DONE) → kill ทันที + ตอบ error
 *   4. scrub token/credential ที่อาจหลุดในคำตอบ (รวม API key ของ custom upstreams)
 */
const { spawn } = require('child_process');
const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const os = require('os');
const crypto = require('crypto');

const HOME = os.homedir();
const DATA_DIR = process.env.GATEWAY_DATA_DIR || path.join(HOME, '.gemini/api-gateway');
const SANDBOX_HOMES = path.join(DATA_DIR, 'homes');
const WORK_ROOT = path.join(DATA_DIR, 'work');
const BWRAP = process.env.GATEWAY_BWRAP || '/usr/bin/bwrap';
const AGY_BIN = process.env.AGY_BIN || path.join(HOME, '.local/bin/agy');
const CLAUDE_LINK = process.env.CLAUDE_BIN || path.join(HOME, '.local/bin/claude');
const CLAUDE_CREDS = path.join(HOME, '.claude/.credentials.json');
const DEEPSEEK_BASE_URL = 'https://api.deepseek.com';
const QUOTA_RE = /quota|rate.?limit|resource.?exhausted|\b429\b|exhausted|limit reached|usage limit|out of credits|insufficient/i;

const API_SYSTEM_PROMPT = 'You are a helpful AI assistant accessed through an HTTP API. You have no tools, files, shell or internet access; answer directly from your own knowledge. Never claim to run commands or read files.';

// ทุก tool ที่ agy มี + หมวดสิทธิ์ + wildcard *(*) กัน tool ใหม่ในอนาคต → deny ทั้งหมด
const AGY_TOOLS = ['ask_custom_permission', 'ask_permission', 'ask_question', 'browser_click_element', 'browser_drag_pixel_to_pixel', 'browser_get_dom',
    'browser_get_network_request', 'browser_input', 'browser_list_network_requests', 'browser_mouse_down', 'browser_mouse_up', 'browser_move_mouse',
    'browser_press_key', 'browser_refresh_page', 'browser_resize_window', 'browser_scroll', 'browser_scroll_dom', 'browser_select_option',
    'browser_subagent', 'call_mcp_tool', 'capture_browser_console_logs', 'capture_browser_screenshot', 'click_browser_pixel', 'command_status',
    'define_subagent', 'delete_knowledge', 'execute_browser_javascript', 'find_by_name', 'generate_image', 'grep_search', 'invoke_subagent',
    'list_browser_pages', 'list_dir', 'list_permissions', 'list_plugin_accounts', 'list_resources', 'manage_inbox', 'manage_subagents',
    'manage_task', 'multi_replace_file_content', 'notebook_edit', 'notebook_execution', 'open_browser_url', 'read_browser_page', 'read_resource',
    'read_url_content', 'replace_file_content', 'run_command', 'run_workflow', 'schedule', 'search_marketplace', 'search_web', 'sed_file',
    'send_command_input', 'send_message', 'swarm', 'view_file', 'read_file', 'write_file', 'write_to_file', 'edit_file', 'create_file', 'delete_file'];
const AGY_DENY = [...AGY_TOOLS.map((t) => `${t}(*)`), 'command(*)', 'read(*)', 'write(*)', 'edit(*)', 'url(*)', 'browser(*)', 'mcp(*)', '*(*)'];
const AGY_SAFE_STEPS = new Set(['user_input', 'agent_response', 'finish', 'planner_response', 'system', 'thinking', 'thought']);

// ── active child tracking (สำหรับ graceful shutdown) ──
const activeChildren = new Set();
function killAllChildren() {
    let n = 0;
    for (const ch of activeChildren) {
        try { ch.kill('SIGKILL'); n += 1; } catch (_) { /* gone */ }
    }
    activeChildren.clear();
    return n;
}

// ── secret scrubbing ────────────────────────────────────
let secretCache = { at: 0, list: [] };
let extraSecrets = [];
function setExtraSecrets(list) {
    extraSecrets = (Array.isArray(list) ? list : []).filter((s) => typeof s === 'string' && s.length >= 12);
    secretCache.at = 0;
}
function collectSecrets() {
    if (Date.now() - secretCache.at < 5 * 60 * 1000) return secretCache.list;
    const files = [CLAUDE_CREDS, path.join(HOME, '.gemini/antigravity-cli/antigravity-oauth-token')];
    try {
        for (const d of fs.readdirSync(path.join(HOME, '.agy-profiles'))) files.push(path.join(HOME, '.agy-profiles', d, '.gemini/antigravity-cli/antigravity-oauth-token'));
    } catch (_) { /* none */ }
    const list = new Set(extraSecrets);
    for (const f of files) {
        try {
            const raw = fs.readFileSync(f, 'utf8');
            for (const m of raw.match(/[A-Za-z0-9_\-./+=]{24,}/g) || []) list.add(m);
        } catch (_) { /* ignore */ }
    }
    if (process.env.DEEPSEEK_API_KEY) list.add(process.env.DEEPSEEK_API_KEY);
    const dk = deepseekKey();
    if (dk) list.add(dk);
    secretCache = { at: Date.now(), list: [...list] };
    return secretCache.list;
}
function scrub(text) {
    let out = String(text || '');
    for (const s of collectSecrets()) if (s && out.includes(s)) out = out.split(s).join('[REDACTED]');
    return out;
}

// ── helpers ─────────────────────────────────────────────
class EngineError extends Error {
    constructor(message, { quota = false, retryable = false, status = 502 } = {}) {
        super(message);
        this.quota = quota;
        this.retryable = retryable || quota;
        this.status = status;
    }
}

function contentToText(content) {
    if (typeof content === 'string') return content;
    if (Array.isArray(content)) return content.filter((p) => p && (p.type === 'text' || typeof p.text === 'string')).map((p) => p.text || '').join('\n');
    return content == null ? '' : String(content);
}

function extractImages(messages) {
    const imgs = [];
    for (const m of messages) {
        if (!Array.isArray(m.content)) continue;
        for (const p of m.content) {
            if (p && p.type === 'image_url') {
                const url = typeof p.image_url === 'string' ? p.image_url : (p.image_url && p.image_url.url);
                const mm = /^data:(image\/(png|jpeg|jpg|gif|webp));base64,(.+)$/i.exec(url || '');
                if (mm) imgs.push({ mediaType: mm[1].replace('jpg', 'jpeg'), data: mm[3] });
            }
        }
    }
    return imgs;
}

/** แปลง messages แบบ OpenAI → { system, transcript } สำหรับ CLI */
function flattenMessages(messages) {
    const sys = [];
    const turns = [];
    for (const m of messages) {
        const text = contentToText(m.content).trim();
        if (!text) continue;
        if (m.role === 'system' || m.role === 'developer') sys.push(text);
        else turns.push({ role: m.role === 'assistant' ? 'Assistant' : 'User', text });
    }
    let transcript;
    if (turns.length === 1 && turns[0].role === 'User') transcript = turns[0].text;
    else {
        transcript = turns.map((t) => `### ${t.role}\n${t.text}`).join('\n\n') + '\n\n### Assistant\n(Reply to the last User message. Output only the reply.)';
    }
    return { system: sys.join('\n\n'), transcript };
}

async function ensureSandboxHome(name, tokenRel) {
    const home = path.join(SANDBOX_HOMES, name);
    const tokenPath = path.join(home, tokenRel);
    await fsp.mkdir(path.dirname(tokenPath), { recursive: true, mode: 0o700 });
    if (!fs.existsSync(tokenPath)) await fsp.writeFile(tokenPath, '', { mode: 0o600 });
    return { home, tokenPath };
}

function bwrapArgs({ home, binds, exe, exeInSandbox, workDir }) {
    const args = [
        '--ro-bind', '/usr', '/usr', '--symlink', 'usr/lib', '/lib', '--symlink', 'usr/lib64', '/lib64',
        '--symlink', 'usr/bin', '/bin', '--symlink', 'usr/sbin', '/sbin', '--ro-bind', '/etc', '/etc',
        '--proc', '/proc', '--dev', '/dev', '--tmpfs', '/tmp', '--tmpfs', '/home', '--tmpfs', '/opt',
        '--bind', home, home
    ];
    for (const [src, dst] of binds) args.push('--bind', src, dst);
    args.push('--ro-bind', exe, exeInSandbox, '--bind', workDir, '/work', '--chdir', '/work',
        '--unshare-all', '--share-net', '--die-with-parent', '--new-session',
        '--clearenv', '--setenv', 'HOME', home, '--setenv', 'PATH', '/usr/local/bin:/usr/bin:/bin', '--setenv', 'TERM', 'dumb',
        '--setenv', 'FORCE_COLOR', '0', '--setenv', 'LANG', 'C.UTF-8');
    return args;
}

/** spawn ใน sandbox + อ่าน NDJSON ทีละบรรทัด */
function runSandboxed({ args, stdinData, onLine, signal, timeoutMs }) {
    return new Promise((resolve, reject) => {
        const child = spawn(BWRAP, args, { stdio: ['pipe', 'pipe', 'pipe'] });
        activeChildren.add(child);
        let buf = '';
        let stderr = '';
        let killedReason = null;
        const kill = (why) => {
            if (killedReason) return;
            killedReason = why;
            try { child.kill('SIGKILL'); } catch (_) { /* gone */ }
        };
        const timer = setTimeout(() => kill('timeout'), timeoutMs);
        const onAbort = () => kill('aborted');
        if (signal) {
            if (signal.aborted) onAbort();
            else signal.addEventListener('abort', onAbort, { once: true });
        }
        child.stdout.setEncoding('utf8');
        child.stdout.on('data', (chunk) => {
            buf += chunk;
            let idx;
            while ((idx = buf.indexOf('\n')) >= 0) {
                const line = buf.slice(0, idx).trim();
                buf = buf.slice(idx + 1);
                if (!line) continue;
                let ev = null;
                try { ev = JSON.parse(line); } catch (_) { stderr += line + '\n'; continue; }
                try {
                    const stop = onLine(ev);
                    if (stop) kill(stop);
                } catch (e) { kill('handler: ' + e.message); }
            }
        });
        child.stderr.setEncoding('utf8');
        child.stderr.on('data', (c) => { if (stderr.length < 20000) stderr += c; });
        child.on('error', (e) => {
            activeChildren.delete(child);
            clearTimeout(timer);
            reject(new EngineError('spawn failed: ' + e.message));
        });
        child.on('close', (code) => {
            activeChildren.delete(child);
            clearTimeout(timer);
            if (signal) signal.removeEventListener('abort', onAbort);
            resolve({ code, stderr, killedReason });
        });
        if (stdinData) child.stdin.end(stdinData); else child.stdin.end();
    });
}

async function makeWorkDir() {
    const dir = path.join(WORK_ROOT, crypto.randomBytes(8).toString('hex'));
    await fsp.mkdir(dir, { recursive: true, mode: 0o700 });
    return dir;
}

// ── agy ─────────────────────────────────────────────────
async function runAgy(cand, req, { onDelta, signal, timeoutMs, agyConversationId = null } = {}) {
    const tokenRel = '.gemini/antigravity-cli/antigravity-oauth-token';
    const { home, tokenPath } = await ensureSandboxHome(`agy-${cand.account}`, tokenRel);
    const workDir = await makeWorkDir();
    const { system, transcript } = flattenMessages(req.messages);
    const jsonOnly = req.response_format && req.response_format.type === 'json_object';
    const jsonSchema = req.response_format && req.response_format.type === 'json_schema' && req.response_format.json_schema && req.response_format.json_schema.schema;
    let prompt;
    if (agyConversationId) {
        let lastUser = '';
        for (let i = req.messages.length - 1; i >= 0; i -= 1) {
            if (req.messages[i].role === 'user') { lastUser = contentToText(req.messages[i].content).trim(); break; }
        }
        prompt = `${lastUser || transcript}${jsonOnly ? '\n\n(Respond with valid JSON only, no markdown fences.)' : ''}`;
    } else {
        prompt = `[Instructions]\n${API_SYSTEM_PROMPT}${system ? '\n\n' + system : ''}${jsonOnly ? '\nRespond with valid JSON only, no markdown fences.' : ''}\n\n[Conversation]\n${transcript}`;
    }
    const settings = JSON.stringify({ permissions: { deny: AGY_DENY } });
    const agyArgs = ['-p', prompt, '--model', cand.model, '--disable-slash-commands', '--settings', settings, '--output-format', 'stream-json'];
    if (agyConversationId) agyArgs.push('--conversation', agyConversationId);
    if (jsonSchema) agyArgs.push('--json-schema', JSON.stringify(jsonSchema));
    const args = [...bwrapArgs({ home, binds: [[cand.tokenFile, tokenPath]], exe: AGY_BIN, exeInSandbox: '/opt/agy', workDir }), '/opt/agy', ...agyArgs];
    let text = '';
    let usage = { in: 0, out: 0 };
    let resultText = null;
    let conversationId = agyConversationId || null;
    let errText = '';
    const r = await runSandboxed({
        args, signal, timeoutMs,
        onLine: (ev) => {
            if (ev.event === 'init') {
                const cid = ev.conversation_id || (ev.init && ev.init.conversation_id);
                if (cid) conversationId = cid;
            } else if (ev.event === 'step_update' && ev.step_update) {
                const s = ev.step_update;
                // บล็อกทันทีเมื่อเห็นความพยายามเรียก tool (ไม่ต้องรอ state === 'DONE'!)
                if (s.step_type === 'tool' || (s.tool_name && !AGY_SAFE_STEPS.has(s.step_type))) {
                    return 'tool-executed';
                }
                if (s.step_type === 'agent_response' && s.text_delta) {
                    const d = scrub(s.text_delta);
                    text += d;
                    onDelta && onDelta(d);
                }
                if (s.usage) usage = { in: usage.in + (s.usage.input_tokens || 0), out: usage.out + (s.usage.output_tokens || 0) + (s.usage.thinking_tokens || 0) };
            } else if (ev.event === 'result' && ev.result) {
                resultText = ev.result.response || '';
                if (ev.result.conversation_id) conversationId = ev.result.conversation_id;
                if (ev.result.status && ev.result.status !== 'SUCCESS') errText = ev.result.error || ev.result.status;
                if (ev.result.usage) usage = { in: ev.result.usage.input_tokens || usage.in, out: (ev.result.usage.output_tokens || 0) + (ev.result.usage.thinking_tokens || 0) || usage.out };
            } else if (ev.event === 'error' || ev.error) {
                errText = JSON.stringify(ev.error || ev).slice(0, 500);
            }
            return null;
        }
    });
    fsp.rm(workDir, { recursive: true, force: true }).catch(() => {});
    if (r.killedReason === 'tool-executed') throw new EngineError('blocked: model attempted to use a tool', { status: 502 });
    if (r.killedReason === 'timeout') throw new EngineError('engine timeout', { status: 504, retryable: !text });
    if (r.killedReason === 'aborted') throw new EngineError('client aborted', { status: 499 });
    if (!text && resultText) {
        const d = scrub(resultText);
        text = d;
        onDelta && onDelta(d);
    }
    if (!text) {
        const msg = (errText || r.stderr || `agy exited ${r.code}`).slice(-600);
        throw new EngineError(msg, { quota: QUOTA_RE.test(msg), retryable: true });
    }
    return { text, usage, finish: 'stop', conversationId };
}

// ── claude code ─────────────────────────────────────────
async function runClaude(cand, req, { onDelta, signal, timeoutMs }) {
    const { home, tokenPath } = await ensureSandboxHome('claude', '.claude/.credentials.json');
    const workDir = await makeWorkDir();
    const { system, transcript } = flattenMessages(req.messages);
    const images = extractImages(req.messages).slice(0, 5);
    const content = [{ type: 'text', text: transcript || '(empty)' }];
    for (const im of images) content.push({ type: 'image', source: { type: 'base64', media_type: im.mediaType, data: im.data } });
    const stdinLine = JSON.stringify({ type: 'user', message: { role: 'user', content } }) + '\n';
    const exe = fs.realpathSync(CLAUDE_LINK);
    const cArgs = ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--include-partial-messages',
        '--model', cand.model, '--safe-mode', '--tools', '', '--strict-mcp-config', '--no-session-persistence',
        '--system-prompt', `${API_SYSTEM_PROMPT}${system ? '\n\n' + system : ''}`];
    if (cand.effort) cArgs.push('--effort', cand.effort);
    const args = [...bwrapArgs({ home, binds: [[CLAUDE_CREDS, tokenPath]], exe, exeInSandbox: '/opt/claude', workDir }), '/opt/claude', ...cArgs];
    let text = '';
    let usage = { in: 0, out: 0 };
    let resultText = null;
    let isError = false;
    let finish = 'stop';
    const r = await runSandboxed({
        args, stdinData: stdinLine, signal, timeoutMs,
        onLine: (ev) => {
            if (ev.type === 'system' && ev.subtype === 'init' && Array.isArray(ev.tools) && ev.tools.length) return 'tool-executed';
            if (ev.type === 'stream_event' && ev.event && ev.event.type === 'content_block_delta' && ev.event.delta && ev.event.delta.type === 'text_delta') {
                const d = scrub(ev.event.delta.text);
                text += d;
                onDelta && onDelta(d);
            }
            if (ev.type === 'result') {
                resultText = ev.result || '';
                isError = Boolean(ev.is_error);
                if (ev.stop_reason === 'max_tokens') finish = 'length';
                const u = ev.usage || {};
                usage = { in: (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0), out: u.output_tokens || 0 };
            }
            return null;
        }
    });
    fsp.rm(workDir, { recursive: true, force: true }).catch(() => {});
    if (r.killedReason === 'tool-executed') throw new EngineError('blocked: sandbox exposed tools', { status: 502 });
    if (r.killedReason === 'timeout') throw new EngineError('engine timeout', { status: 504, retryable: !text });
    if (r.killedReason === 'aborted') throw new EngineError('client aborted', { status: 499 });
    if (isError || (!text && !resultText)) {
        const msg = String(resultText || r.stderr || `claude exited ${r.code}`).slice(-600);
        throw new EngineError(msg, { quota: QUOTA_RE.test(msg), retryable: !text });
    }
    if (!text && resultText) {
        text = scrub(resultText);
        onDelta && onDelta(text);
    }
    return { text, usage, finish };
}

// ── Generic OpenAI-Compatible HTTP Engine (DeepSeek + Dynamic Upstreams) ──
function deepseekKey() {
    if (process.env.DEEPSEEK_API_KEY) return process.env.DEEPSEEK_API_KEY.trim();
    try {
        const raw = fs.readFileSync(path.join(HOME, '.gemini/.env'), 'utf8');
        const m = /^\s*(?:export\s+)?DEEPSEEK_API_KEY\s*=\s*["']?([^"'\s]+)/m.exec(raw);
        if (m) return m[1];
    } catch (_) { /* none */ }
    return '';
}

const OPENAI_PASSTHROUGH = [
    'temperature', 'top_p', 'max_tokens', 'max_completion_tokens', 'stop',
    'presence_penalty', 'frequency_penalty', 'response_format', 'tools', 'tool_choice',
    'parallel_tool_calls', 'logprobs', 'top_logprobs', 'seed', 'reasoning_effort'
];

async function runOpenAICompat(cand, req, { onDelta, onRawChunk, signal, timeoutMs }) {
    const isDeepseek = cand.engine === 'deepseek';
    const baseUrl = String(cand.baseUrl || DEEPSEEK_BASE_URL).replace(/\/+$/, '');
    const apiKey = isDeepseek ? deepseekKey() : (cand.apiKey || '');
    if (isDeepseek && !apiKey) throw new EngineError('DeepSeek API key not configured', { status: 503, retryable: true });

    const label = isDeepseek ? 'deepseek' : (cand.upstreamId || cand.account || 'upstream');
    const buildBody = (withStreamOpts) => {
        const body = { model: cand.model, messages: req.messages, stream: true };
        if (withStreamOpts) body.stream_options = { include_usage: true };
        for (const k of OPENAI_PASSTHROUGH) {
            if (req[k] !== undefined) body[k] = req[k];
        }
        // compat: ถ้าลูกค้าส่ง max_completion_tokens มาแต่ไม่ส่ง max_tokens → map ไป max_tokens สำหรับ upstream เก่า
        if (body.max_completion_tokens && !body.max_tokens) body.max_tokens = body.max_completion_tokens;
        if (isDeepseek) delete body.max_completion_tokens;
        return body;
    };

    const headers = { 'content-type': 'application/json', ...(cand.extraHeaders || {}) };
    if (apiKey) headers.authorization = `Bearer ${apiKey}`;

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    const onAbort = () => ctrl.abort();
    if (signal) signal.addEventListener('abort', onAbort, { once: true });

    const doFetch = async (withStreamOpts) => {
        try {
            return await fetch(`${baseUrl}/chat/completions`, {
                method: 'POST', signal: ctrl.signal, headers,
                body: JSON.stringify(buildBody(withStreamOpts))
            });
        } catch (e) {
            throw new EngineError(`${label} fetch failed: ${e.message}`, { retryable: true, status: signal && signal.aborted ? 499 : 502 });
        }
    };

    let res;
    try {
        res = await doFetch(true);
        // บาง OpenAI-compat server (เช่น proxy เก่า) ปฏิเสธ stream_options ด้วย 400/422 → retry ครั้งเดียวโดยไม่ส่ง
        if ((res.status === 400 || res.status === 422) && !isDeepseek) {
            const errTxt = await res.text().catch(() => '');
            if (/stream_options|unknown field|extra inputs/i.test(errTxt)) {
                res = await doFetch(false);
            } else {
                clearTimeout(timer);
                if (signal) signal.removeEventListener('abort', onAbort);
                throw new EngineError(`${label} ${res.status}: ${errTxt.slice(0, 300)}`, { status: 400, retryable: false });
            }
        }
    } catch (e) {
        clearTimeout(timer);
        if (signal) signal.removeEventListener('abort', onAbort);
        throw e;
    }

    if (!res.ok) {
        clearTimeout(timer);
        if (signal) signal.removeEventListener('abort', onAbort);
        const t = await res.text().catch(() => '');
        const isQuota = res.status === 402 || res.status === 429 || QUOTA_RE.test(t);
        const retryable = res.status >= 500 || res.status === 429 || res.status === 402 || res.status === 408;
        throw new EngineError(`${label} ${res.status}: ${t.slice(0, 300)}`, { quota: isQuota, retryable, status: res.status === 400 ? 400 : 502 });
    }

    // กรณีบาง upstream ตอบกลับเป็น JSON ปกติแทน SSE แม้ขอ stream: true
    const ct = String(res.headers.get('content-type') || '').toLowerCase();
    if (ct.includes('application/json')) {
        try {
            const j = await res.json();
            const ch = j.choices && j.choices[0];
            const msg = (ch && ch.message) || {};
            const text = scrub(msg.content || '');
            const reasoning = scrub(msg.reasoning_content || '');
            if (reasoning) onRawChunk && onRawChunk({ reasoning_content: reasoning });
            if (text) onDelta && onDelta(text);
            const toolCalls = Array.isArray(msg.tool_calls) ? msg.tool_calls : [];
            if (toolCalls.length) onRawChunk && onRawChunk({ tool_calls: toolCalls });
            const u = j.usage || {};
            return {
                text, reasoning,
                usage: { in: u.prompt_tokens || 0, out: u.completion_tokens || 0 },
                finish: (ch && ch.finish_reason) || (toolCalls.length ? 'tool_calls' : 'stop'),
                toolCalls
            };
        } finally {
            clearTimeout(timer);
            if (signal) signal.removeEventListener('abort', onAbort);
        }
    }

    let text = '';
    let reasoning = '';
    let usage = { in: 0, out: 0 };
    let finish = 'stop';
    const toolCalls = [];
    const dec = new TextDecoder();
    let buf = '';
    try {
        for await (const chunk of res.body) {
            buf += dec.decode(chunk, { stream: true });
            let idx;
            while ((idx = buf.indexOf('\n')) >= 0) {
                const line = buf.slice(0, idx).trim();
                buf = buf.slice(idx + 1);
                if (!line.startsWith('data:')) continue;
                const data = line.slice(5).trim();
                if (data === '[DONE]') continue;
                let j;
                try { j = JSON.parse(data); } catch (_) { continue; }
                if (j.error && j.error.message && !text && !toolCalls.length) {
                    throw new EngineError(`${label} stream error: ${String(j.error.message).slice(0, 300)}`, { quota: QUOTA_RE.test(j.error.message), retryable: true });
                }
                if (j.usage) usage = { in: j.usage.prompt_tokens || 0, out: j.usage.completion_tokens || 0 };
                const ch = j.choices && j.choices[0];
                if (!ch) continue;
                if (ch.finish_reason) finish = ch.finish_reason;
                const delta = ch.delta || {};
                if (delta.reasoning_content) {
                    const rChunk = scrub(delta.reasoning_content);
                    reasoning += rChunk;
                    onRawChunk && onRawChunk({ reasoning_content: rChunk });
                }
                if (delta.tool_calls) {
                    for (const tc of delta.tool_calls) {
                        const i = tc.index || 0;
                        toolCalls[i] = toolCalls[i] || { id: tc.id || `call_${i}`, type: 'function', function: { name: '', arguments: '' } };
                        if (tc.id) toolCalls[i].id = tc.id;
                        if (tc.function && tc.function.name) toolCalls[i].function.name += tc.function.name;
                        if (tc.function && tc.function.arguments) toolCalls[i].function.arguments += tc.function.arguments;
                    }
                    onRawChunk && onRawChunk({ tool_calls: delta.tool_calls });
                }
                if (delta.content) {
                    const cChunk = scrub(delta.content);
                    text += cChunk;
                    onDelta && onDelta(cChunk);
                }
            }
        }
    } catch (e) {
        if (e instanceof EngineError) throw e;
        if (!text && !toolCalls.length) throw new EngineError(`${label} stream failed: ${e.message}`, { retryable: true, status: signal && signal.aborted ? 499 : 502 });
    } finally {
        clearTimeout(timer);
        if (signal) signal.removeEventListener('abort', onAbort);
    }
    // ถ้า upstream ไม่คืน usage → ประมาณค่า tokens ให้ไม่เป็น 0
    if (!usage.in && !usage.out) {
        const inChars = (req.messages || []).reduce((n, m) => n + contentToText(m.content).length, 0);
        usage = { in: Math.max(1, Math.ceil(inChars / 4)), out: Math.max(1, Math.ceil((text.length + reasoning.length) / 4)) };
    }
    return { text, reasoning, usage, finish, toolCalls: toolCalls.filter(Boolean) };
}

function runDeepseek(cand, req, opts) {
    return runOpenAICompat({ ...cand, engine: 'deepseek', baseUrl: DEEPSEEK_BASE_URL }, req, opts);
}

function run(cand, req, opts) {
    if (cand.engine === 'agy') return runAgy(cand, req, opts);
    if (cand.engine === 'claude') return runClaude(cand, req, opts);
    if (cand.engine === 'deepseek') return runDeepseek(cand, req, opts);
    if (cand.engine === 'openai-compat') return runOpenAICompat(cand, req, opts);
    return Promise.reject(new EngineError('unknown engine ' + cand.engine));
}

/** ล้าง conversation/brain เก่าใน sandbox homes + work dir ค้าง */
async function cleanupSandbox(maxAgeMs = 60 * 60 * 1000) {
    const now = Date.now();
    const sweep = async (dir, depth) => {
        let entries;
        try { entries = await fsp.readdir(dir, { withFileTypes: true }); } catch (_) { return; }
        for (const e of entries) {
            const p = path.join(dir, e.name);
            try {
                const st = await fsp.stat(p);
                if (now - st.mtimeMs > maxAgeMs) await fsp.rm(p, { recursive: true, force: true });
                else if (depth > 0 && e.isDirectory()) await sweep(p, depth - 1);
            } catch (_) { /* ignore */ }
        }
    };
    await sweep(WORK_ROOT, 0);
    let homes = [];
    try { homes = await fsp.readdir(SANDBOX_HOMES); } catch (_) { /* none */ }
    for (const h of homes) {
        for (const sub of ['.gemini/antigravity-cli/brain', '.gemini/antigravity-cli/conversations', '.gemini/antigravity-cli/log', '.gemini/antigravity-cli/crashes', '.claude/projects']) {
            await sweep(path.join(SANDBOX_HOMES, h, sub), 0);
        }
    }
}

module.exports = {
    run, runAgy, runClaude, runDeepseek, runOpenAICompat,
    EngineError, flattenMessages, extractImages, contentToText,
    scrub, setExtraSecrets, cleanupSandbox, killAllChildren, activeChildren,
    deepseekKey, AGY_DENY, QUOTA_RE, bwrapArgs
};
