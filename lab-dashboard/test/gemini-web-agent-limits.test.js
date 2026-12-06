'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const geminiWebAgent = require('../gemini-web-agent');
const { compactMessagesForTurn } = require('../openai-agent-tools');

test('gemini-web-agent defaults to 20 max steps and 210s ask timeout', () => {
    assert.equal(geminiWebAgent.GEMINI_WEB_MAX_STEPS, 20);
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
