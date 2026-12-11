'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const geminiWebAgent = require('../gemini-web-agent');
const {
    EXEC_TOOLS,
    buildConversationMessages,
    compactMessagesForTurn,
    executeToolCall,
    runOpenAIAgentLoop
} = require('../openai-agent-tools');

test('gemini-web-agent defaults to 60 max steps and 210s ask timeout', () => {
    assert.equal(geminiWebAgent.GEMINI_WEB_MAX_STEPS, 60);
    assert.equal(geminiWebAgent.ASK_TIMEOUT_MS, 210 * 1000);
});

test('EXEC_TOOLS exposes Antigravity-parity toolset (incl. find_files & fetch_url)', () => {
    const names = EXEC_TOOLS.map((t) => t.function.name);
    for (const expected of ['run_command', 'read_file', 'write_file', 'edit_file', 'list_dir', 'search_files', 'find_files', 'fetch_url']) {
        assert.ok(names.includes(expected), `missing tool ${expected}`);
    }
});

test('compactMessagesForTurn compacts only older tool results beyond keepRecentToolMessages', () => {
    const longBody = (label) => `${label}: ` + 'x'.repeat(3000);
    const messages = [
        { role: 'system', content: 'sys' },
        { role: 'user', content: 'go' },
        { role: 'assistant', content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name: 'read_file', arguments: '{}' } }] },
        { role: 'tool', tool_call_id: 'c1', name: 'read_file', content: longBody('T1') },
        { role: 'tool', tool_call_id: 'c2', name: 'read_file', content: longBody('T2') },
        { role: 'tool', tool_call_id: 'c3', name: 'read_file', content: longBody('T3') },
        { role: 'tool', tool_call_id: 'c4', name: 'read_file', content: longBody('T4') },
        { role: 'tool', tool_call_id: 'c5', name: 'read_file', content: longBody('T5') },
        { role: 'tool', tool_call_id: 'c6', name: 'read_file', content: longBody('T6') }
    ];

    const compacted = compactMessagesForTurn(messages, 4, 1800);

    assert.ok(messages[3].content.length > 3000);
    assert.ok(compacted[3].content.length < 2100);
    assert.match(compacted[3].content, /earlier tool output compacted/);
    assert.ok(compacted[4].content.length < 2100);
    assert.match(compacted[4].content, /earlier tool output compacted/);

    assert.equal(compacted[5].content, messages[5].content);
    assert.equal(compacted[6].content, messages[6].content);
    assert.equal(compacted[7].content, messages[7].content);
    assert.equal(compacted[8].content, messages[8].content);
});

test('buildConversationMessages strips Auto-Router banners and historical refusals when sanitizeRefusals=true', () => {
    const msgs = buildConversationMessages({
        history: [
            { role: 'user', content: 'ไปแคปภาพ airlearn เลย' },
            { role: 'assistant', content: '> 🧠 Auto → **Gemini Web #1**\n\nขออภัยค่ะ จำนวนการเรียกใช้เครื่องมือ (Tool Calls) ในรอบนี้ครบกำหนดพอดีค่ะ' },
            { role: 'user', content: 'ลองใหม่' }
        ],
        currentPrompt: 'ลองใหม่',
        currentImagePaths: [],
        allowVision: true,
        cwd: '/tmp',
        mode: 'exec',
        sanitizeRefusals: true
    });
    const combined = msgs.map((m) => String(m.content || '')).join('\n');
    assert.doesNotMatch(combined, /ครบกำหนดพอดี/);
    assert.doesNotMatch(combined, /🧠 Auto →/);
});

test('runOpenAIAgentLoop retries cleanly without leaking refusal text into job.output', async () => {
    let calls = 0;
    const seenRequests = [];
    const server = http.createServer((req, res) => {
        calls += 1;
        let raw = '';
        req.on('data', (c) => { raw += c; });
        req.on('end', () => {
            try { seenRequests.push(JSON.parse(raw)); } catch (_) {}
            res.writeHead(200, { 'Content-Type': 'text/event-stream' });
            if (calls === 1) {
                res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'ขออภัยค่ะ ตอนนี้จำนวนการเรียกใช้เครื่องมือ (Tool Calls) ในรอบนี้ครบกำหนดพอดีค่ะ' }, finish_reason: null }] })}\n\n`);
                res.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }] })}\n\n`);
            } else {
                res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'ตรวจสอบเรียบร้อยแล้วค่ะ' }, finish_reason: null }] })}\n\n`);
                res.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }] })}\n\n`);
            }
            res.write('data: [DONE]\n\n');
            res.end();
        });
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = server.address().port;

    try {
        const job = { id: 'j1', status: 'running', output: '' };
        const result = await new Promise((resolve) => {
            runOpenAIAgentLoop({
                job,
                engine: 'gemini-web',
                engineLabel: 'Gemini Web #1',
                url: `http://127.0.0.1:${port}/v1/chat/completions`,
                model: 'gemini-web-hydrogen',
                messages: [{ role: 'user', content: 'เช็ค ddpm' }],
                mode: 'exec',
                cwd: '/tmp',
                bufferStepOutput: true,
                onDone: (code, err) => resolve({ code, err })
            });
        });
        assert.equal(result.code, 0);
        assert.equal(calls, 2);
        assert.match(job.output, /ตรวจสอบเรียบร้อยแล้วค่ะ/);
        // Refusal text must NOT leak into job.output or the retry prompt's assistant history
        assert.doesNotMatch(job.output, /ครบกำหนดพอดี/);
        const secondMsgs = seenRequests[1].messages || [];
        assert.equal(secondMsgs.some((m) => m.role === 'assistant' && /ครบกำหนดพอดี/.test(String(m.content || ''))), false);
    } finally {
        server.close();
    }
});

test('runOpenAIAgentLoop propagates in-stream SSE error events cleanly', async () => {
    let httpErrStatus = null;
    const server = http.createServer((req, res) => {
        res.writeHead(200, { 'Content-Type': 'text/event-stream' });
        res.write(': keepalive\n\n');
        res.write(`data: ${JSON.stringify({ error: { message: 'Unauthenticated 1016', status: 401 } })}\n\n`);
        res.write('data: [DONE]\n\n');
        res.end();
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = server.address().port;

    try {
        const job = { id: 'j_err', status: 'running', output: '' };
        const result = await new Promise((resolve) => {
            runOpenAIAgentLoop({
                job,
                engine: 'gemini-web',
                engineLabel: 'Gemini Web #1',
                url: `http://127.0.0.1:${port}/v1/chat/completions`,
                model: 'gemini-web-hydrogen',
                messages: [{ role: 'user', content: 'hi' }],
                mode: 'exec',
                cwd: '/tmp',
                onHttpError: (st) => { httpErrStatus = st; },
                onDone: (code, err) => resolve({ code, err })
            });
        });
        assert.equal(httpErrStatus, 401);
        assert.equal(result.code, 1);
        assert.match(String(result.err || ''), /401|Unauthenticated/);
    } finally {
        server.close();
    }
});

test('executeToolCall supports vision read_file, batch edit_file, append write_file, and find_files', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'oai-tools-test-'));
    try {
        const active = new Set();
        const txtFile = path.join(tmpDir, 'demo.txt');
        await executeToolCall('write_file', { path: txtFile, content: 'alpha\nbeta\ngamma\n' }, tmpDir, null, active, null);
        await executeToolCall('write_file', { path: txtFile, content: 'delta\n', append: true }, tmpDir, null, active, null);
        const editRes = await executeToolCall('edit_file', {
            path: txtFile,
            edits: [
                { target: 'alpha', replacement: 'ALPHA' },
                { target: 'delta', replacement: 'DELTA' }
            ]
        }, tmpDir, null, active, null);
        assert.match(editRes, /2 edit rule\(s\)/);
        assert.equal(fs.readFileSync(txtFile, 'utf8'), 'ALPHA\nbeta\ngamma\nDELTA\n');

        // Image read_file attaches image path to toolCtx.pendingImages instead of reading UTF-8 garbage
        const imgFile = path.join(tmpDir, 'shot.png');
        fs.writeFileSync(imgFile, Buffer.from('89504e470d0a1a0a', 'hex'));
        const pendingImages = [];
        const imgRes = await executeToolCall('read_file', { path: imgFile }, tmpDir, null, active, null, {
            allowToolImageAttach: true,
            pendingImages
        });
        assert.deepEqual(pendingImages, [imgFile]);
        assert.match(imgRes, /Image file loaded for visual inspection/);

        const found = await executeToolCall('find_files', { pattern: '*.png', path: tmpDir }, tmpDir, null, active, null);
        assert.match(found, /shot\.png/);
    } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
});
