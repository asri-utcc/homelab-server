const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const serverJsPath = path.join(__dirname, '..', 'server.js');
const serverSrc = fs.readFileSync(serverJsPath, 'utf8');

test('server.js requires pdf-studio-manager', () => {
    assert.match(serverSrc, /require\(['"]\.\/pdf-studio-manager['"]\)/);
});

test('server.js MIME table includes .mjs and .wasm with expected Content-Types', () => {
    assert.match(serverSrc, /['"]\.mjs['"]\s*:\s*['"]text\/javascript/);
    assert.match(serverSrc, /['"]\.wasm['"]\s*:\s*['"]application\/wasm['"]/);
});

test('server.js routes /pdf and /pdf-studio to /pdf-studio.html', () => {
    assert.match(
        serverSrc,
        /p\s*===\s*['"]\/pdf['"][\s\S]{0,120}p\s*===\s*['"]\/pdf-studio['"][\s\S]{0,120}serveStatic\(req,\s*res,\s*['"]\/pdf-studio\.html['"]\)/
    );
});

test('server.js hooks /api/pdf-studio/ to pdf-studio-manager handle', () => {
    assert.match(
        serverSrc,
        /p\.startsWith\(['"]\/api\/pdf-studio\/['"]\)\s*&&\s*await\s+pdfStudio\.handle\(/
    );
});
