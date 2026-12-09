'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const ff = require('../flow-factory-manager');

test('has 10 built-in diverse modern urban characters', async () => {
  assert.equal(ff.BUILTIN_CHARACTERS.length, 10);
  const chars = await ff.listCharacters();
  assert.ok(chars.length >= 10);
  const categories = new Set(chars.map((c) => c.category));
  for (const req of ['kid', 'adult', 'senior', 'cartoon', 'pet']) {
    assert.ok(categories.has(req), `missing category ${req}`);
  }
  for (const c of chars) {
    assert.ok(c.faceSheetPrompt && c.faceSheetPrompt.includes('90-degree side profile'));
    assert.ok(c.bodySheetPrompt && c.bodySheetPrompt.includes('full-body'));
  }
});

test('has TikTok Shop, Shopee Video, and Webhook publish ports', async () => {
  const ports = await ff.listPorts();
  const keys = new Set(ports.map((p) => p.key));
  for (const req of ['tiktok', 'shopee', 'facebook', 'youtube', 'telegram', 'webhook']) {
    assert.ok(keys.has(req), `missing port ${req}`);
  }
});

test('resolveSafeFile blocks path traversal', async () => {
  assert.equal(await ff.resolveSafeFile('../etc/passwd'), null);
  assert.equal(await ff.resolveSafeFile('../../server.js'), null);
});

test('credit guard rejects generate without dry-run', async () => {
  const proj = await ff.createProject({
    title: 'Unit Test Mop Ad',
    characterId: 'char-thai-woman-pleng',
    durationSec: 20,
  });
  try {
    await assert.rejects(
      () => ff.runProjectGenerate(proj.id, { confirmedMaxCredits: 30 }),
      /Dry-Run/i
    );
  } finally {
    await ff.deleteProject(proj.id);
  }
});
