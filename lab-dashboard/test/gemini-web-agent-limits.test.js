'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');

const geminiWebAgent = require('../gemini-web-agent');
const { compactMessagesForTurn, runOpenAIAgentLoop } = require('../openai-agent-tools');

test('gemini-web-agent defaults to 60 max steps and 210s ask timeout', () => {
    assert.equal(geminiWebAgent.GEMINI_WEB_MAX_STEPS, 60);
    assert.equal(geminiWebAgent.ASK_TIMEOUT_MS, 210 * 1000);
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

    // Original array is untouched
    assert.ok(messages[3].content.length > 3000);

    // T1 and T2 (older than latest 4) are compacted
    assert.ok(compacted[3].content.length < 2100);
    assert.match(compacted[3].content, /earlier tool output compacted/);
    assert.ok(compacted[4].content.length < 2100);
    assert.match(compacted[4].content, /earlier tool output compacted/);

    // T3..T6 (latest 4) remain full-length
    assert.equal(compacted[5].content, messages[5].content);
    assert.equal(compacted[6].content, messages[6].content);
    assert.equal(compacted[7].content, messages[7].content);
    assert.equal(compacted[8].content, messages[8].content);
});

test('runOpenAIAgentLoop retries once when gemini-web returns a false tool-quota refusal in exec mode', async () => {
    let calls = 0;
    const server = http.createServer((req, res) => {
        calls += 1;
        res.writeHead(200, { 'Content-Type': 'text/event-stream' });
        if (calls === 1) {
            res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'ขออภัยค่ะ ตอนนี้โควตาการเรียกใช้เครื่องมือ (Tool calls) ของรอบนี้หมดลงแล้ว' }, finish_reason: null }] })}\n\n`);
            res.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }] })}\n\n`);
        } else {
            res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'ตรวจสอบเรียบร้อยแล้วค่ะ' }, finish_reason: null }] })}\n\n`);
            res.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }] })}\n\n`);
        }
        res.write('data: [DONE]\n\n');
        res.end();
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
                onDone: (code, err) => resolve({ code, err })
            });
        });
        assert.equal(result.code, 0);
        assert.equal(calls, 2);
        assert.match(job.output, /ตรวจสอบเรียบร้อยแล้วค่ะ/);
    } finally {
        server.close();
    }
});
