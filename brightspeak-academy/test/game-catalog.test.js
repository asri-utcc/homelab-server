'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const gameCatalogMod = require('../lib/game-catalog');
const { createServer } = require('../server');
const dbMod = require('../lib/db');
const authMod = require('../lib/auth');

test('game catalog covers all 37 curated games with complete Thai guides and real PNG screenshots', () => {
  const cat = gameCatalogMod.buildGameCatalog();
  assert.equal(cat.totalGames, 37);
  assert.equal(cat.subjects.length, 2);

  const en = cat.subjects.find((s) => s.id === 'english');
  const ma = cat.subjects.find((s) => s.id === 'math');
  assert.equal(en.totalGames, 23);
  assert.equal(ma.totalGames, 14);
  assert.ok(ma.totalSkills >= 70);

  for (const g of cat.games) {
    assert.ok(g.nameTh && g.nameTh.length > 2, `${g.id} missing nameTh`);
    assert.ok(g.summaryTh && g.summaryTh.length > 10, `${g.id} missing summaryTh`);
    assert.ok(g.studentSeesTh && g.studentSeesTh.length > 10, `${g.id} missing studentSeesTh`);
    assert.ok(Array.isArray(g.howToPlayTh) && g.howToPlayTh.length >= 3, `${g.id} missing howToPlayTh`);
    assert.ok(g.teacherRoleTh && g.teacherRoleTh.length > 10, `${g.id} missing teacherRoleTh`);
    assert.ok(Array.isArray(g.adminCheckpointsTh) && g.adminCheckpointsTh.length >= 1, `${g.id} missing adminCheckpointsTh`);
    assert.ok(g.screenshotUrl, `${g.id} missing screenshotUrl`);
    const absImg = path.join(__dirname, '..', 'public', g.screenshotUrl);
    assert.ok(fs.existsSync(absImg), `${g.id} screenshot missing on disk: ${absImg}`);
    if (g.hasQuizPhase) {
      assert.ok(g.screenshotQuizUrl, `${g.id} missing quiz phase screenshotUrl`);
    }
    if (g.subject === 'math') {
      assert.ok(g.skills.length >= 1, `${g.id} missing math skills`);
    }
  }
});

test('buildPreviewPayload hydrates every single one of the 37 games cleanly', () => {
  const conn = dbMod.getDb();
  const cat = gameCatalogMod.buildGameCatalog();
  for (const g of cat.games) {
    const p = gameCatalogMod.buildPreviewPayload(g.id, { level: g.minLevel, lang: 'th', seed: 12345 }, conn);
    assert.ok(p, `preview failed for ${g.id}`);
    assert.equal(p.gameDef.id, g.id);
    assert.ok(p.payload && typeof p.payload === 'object');
    assert.ok(Array.isArray(p.availableLevels) && p.availableLevels.length >= 1);
    if (g.subject === 'math') {
      assert.ok(Array.isArray(p.payload.problems) && p.payload.problems.length >= 1, `${g.id} no math problems`);
    }
  }
});

test('admin game-catalog HTTP API enforces superadmin auth and serves catalog + live preview', async () => {
  const conn = dbMod.getDb();
  const server = createServer(conn);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  try {
    // 1. Unauthenticated -> 401/403
    const rUnauth = await fetch(`${base}/api/admin/game-catalog`);
    assert.ok(rUnauth.status === 401 || rUnauth.status === 403);

    // 2. Student token -> 403
    const stuToken = authMod.signPayload({ role: 'student', studentId: 'stu_test', familyId: 'fam_test' });
    const rStu = await fetch(`${base}/api/admin/game-catalog`, {
      headers: { Cookie: `${authMod.COOKIE_NAME}=${encodeURIComponent(stuToken)}` }
    });
    assert.equal(rStu.status, 403);

    // 3. SuperAdmin -> 200 catalog + 200 live preview
    const adminRow = conn.prepare("SELECT id, family_id FROM users WHERE role = 'superadmin' LIMIT 1").get();
    const admToken = authMod.signPayload({ role: 'superadmin', userId: adminRow.id, familyId: adminRow.family_id });
    const cookieHeader = `${authMod.COOKIE_NAME}=${encodeURIComponent(admToken)}`;

    const rCat = await fetch(`${base}/api/admin/game-catalog`, { headers: { Cookie: cookieHeader } });
    assert.equal(rCat.status, 200);
    const catJson = await rCat.json();
    assert.equal(catJson.ok, true);
    assert.equal(catJson.totalGames, 37);

    const rPrev = await fetch(`${base}/api/admin/game-catalog/preview`, {
      method: 'POST',
      headers: { Cookie: cookieHeader, 'Content-Type': 'application/json' },
      body: JSON.stringify({ gameId: 'math-pizza-fractions', level: 5, lang: 'th' })
    });
    assert.equal(rPrev.status, 200);
    const prevJson = await rPrev.json();
    assert.equal(prevJson.ok, true);
    assert.equal(prevJson.gameDef.id, 'math-pizza-fractions');
    assert.ok(prevJson.payload.problems.length >= 1);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
