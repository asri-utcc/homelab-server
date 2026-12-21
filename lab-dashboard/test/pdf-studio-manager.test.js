'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
    PDF_STUDIO_OPS,
    validateConvertRequest,
    sanitizeFileName,
    buildJobSpec,
} = require('../pdf-studio-manager');

const EXPECTED_OPS = [
    'office2pdf',
    'pdf2docx',
    'pdf2xlsx',
    'pdf2pptx',
    'pdf2epub',
    'pdf2svg',
    'epub2pdf',
    'dxf2pdf',
    'dwg2pdf',
    'pdf2pdfa',
    'compress-max',
    'protect',
    'unlock',
    'repair',
];

test('PDF_STUDIO_OPS contains all 14 expected operations', () => {
    assert.equal(Object.keys(PDF_STUDIO_OPS).length, 14);
    for (const op of EXPECTED_OPS) {
        assert.ok(PDF_STUDIO_OPS[op], `missing op: ${op}`);
        assert.ok(typeof PDF_STUDIO_OPS[op].label === 'string' && PDF_STUDIO_OPS[op].label.length > 0);
        assert.ok(Array.isArray(PDF_STUDIO_OPS[op].from) && PDF_STUDIO_OPS[op].from.length > 0);
        assert.ok(typeof PDF_STUDIO_OPS[op].to === 'string' && PDF_STUDIO_OPS[op].to.length > 0);
    }
});

test('validateConvertRequest validates op, extension, size, and opts length', () => {
    const okRes = validateConvertRequest({ op: 'office2pdf', name: 'report.docx', size: 1024, opts: { a: 1 } });
    assert.equal(okRes.ok, true);
    assert.equal(okRes.ext, 'docx');

    const badOp = validateConvertRequest({ op: 'unknown_op', name: 'a.pdf', size: 100 });
    assert.equal(badOp.ok, false);
    assert.equal(badOp.status, 400);

    const badExt = validateConvertRequest({ op: 'pdf2docx', name: 'image.png', size: 100 });
    assert.equal(badExt.ok, false);
    assert.equal(badExt.status, 400);

    const tooBig = validateConvertRequest({ op: 'pdf2docx', name: 'big.pdf', size: 201 * 1024 * 1024 });
    assert.equal(tooBig.ok, false);
    assert.equal(tooBig.status, 413);

    const longOpts = validateConvertRequest({
        op: 'protect',
        name: 'doc.pdf',
        size: 100,
        opts: { pad: 'x'.repeat(4200) },
    });
    assert.equal(longOpts.ok, false);
    assert.equal(longOpts.status, 400);
});

test('sanitizeFileName strips path traversal and forbidden characters', () => {
    assert.equal(sanitizeFileName('../../etc/passwd'), 'passwd');
    assert.equal(sanitizeFileName('..\\..\\bad:file*name?.pdf'), 'badfilename.pdf');
    assert.equal(sanitizeFileName('...'), 'file');
    assert.equal(sanitizeFileName(''), 'file');
    assert.ok(sanitizeFileName('a'.repeat(200) + '.pdf').length <= 120);
    assert.ok(sanitizeFileName('a'.repeat(200) + '.pdf').endsWith('.pdf'));
});

test('buildJobSpec("protect") includes --op protect and --opts in cmdPosix and cmdWin', () => {
    const spec = buildJobSpec('protect');
    assert.equal(spec.name, 'pdf-studio-protect');
    assert.deepEqual(spec.requires, ['python']);
    assert.equal(spec.cacheKey, 'pdf-studio-py-v2');
    assert.equal(spec.timeoutSec, 900);
    assert.ok(spec.setup.windows.includes('python.exe -m pip'));
    assert.ok(!spec.setup.windows.includes('pip install -U pip'));
    assert.ok(spec.cmdPosix.includes('--op protect'));
    assert.ok(spec.cmdPosix.includes('--opts'));
    assert.ok(spec.cmdWin.includes('--op protect'));
    assert.ok(spec.cmdWin.includes('--opts'));
    assert.ok(spec.command.posix.includes('--op protect'));
    assert.ok(spec.command.windows.includes('--op protect'));
});
