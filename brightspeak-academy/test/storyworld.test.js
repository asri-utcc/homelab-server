'use strict';
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bs-storyworld-test-'));
process.env.BRIGHTSPEAK_DATA_DIR = tmpDir;

const dbMod = require('../lib/db');
const { createServer } = require('../server');
const { STORIES } = require('../lib/stories');
const { PHONICS_UNITS } = require('../lib/phonics');

let conn;
let server;
let baseUrl;
let studentCookie = '';
let studentId = '';

async function reqJson(urlPath, opts = {}) {
  const res = await fetch(`${baseUrl}${urlPath}`, {
    headers: {
      'content-type': 'application/json',
      ...(opts.cookie ? { cookie: opts.cookie } : {}),
      ...(opts.headers || {})
    },
    ...opts
  });
  const setCookie = res.headers.get('set-cookie') || '';
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data, cookie: setCookie ? setCookie.split(';')[0] : '' };
}

describe('BrightSpeak StoryWorld (Monkey Stories Upgrade)', () => {
  before(async () => {
    conn = dbMod.openDb(path.join(tmpDir, 'test.db'));
    server = createServer(conn);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    baseUrl = `http://127.0.0.1:${addr.port}`;

    // Login as seeded student Poom (PIN 1111)
    const fam = await reqJson('/api/auth/family-code', {
      method: 'POST',
      body: JSON.stringify({ familyCode: 'VIP-HOME01' })
    });
    assert.equal(fam.status, 200);
    studentId = fam.data.students[0].id;
    const pin = await reqJson('/api/auth/student-pin', {
      method: 'POST',
      body: JSON.stringify({ studentId, pin: '1111' })
    });
    assert.equal(pin.status, 200);
    studentCookie = pin.cookie;
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
    try { conn.close(); } catch (_) {}
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('serves full StoryWorld catalog with 8 interactive stories, 4 phonics units, and 20 stickers', async () => {
    const r = await reqJson('/api/storyworld/catalog');
    assert.equal(r.status, 200);
    assert.equal(r.data.stories.length, STORIES.length);
    assert.equal(r.data.stories.length, 8);
    assert.equal(r.data.phonicsUnits.length, PHONICS_UNITS.length);
    assert.equal(r.data.phonicsUnits.length, 4);
    assert.equal(r.data.stickerScenes.length, 3);
    assert.ok(r.data.stickers.length >= 20);
  });

  it('tracks story hotspots, awards stars + exclusive sticker on completion, and updates daily quest', async () => {
    const storyId = STORIES[0].id;
    const before = await reqJson(`/api/students/${studentId}/storyworld`, { cookie: studentCookie });
    assert.equal(before.status, 200);
    assert.equal(before.data.storyWorld.storiesCompletedCount, 0);

    // Tap 3 hotspots
    const tap = await reqJson(`/api/students/${studentId}/stories/${storyId}/progress`, {
      method: 'POST',
      cookie: studentCookie,
      body: JSON.stringify({ pagesRead: 3, hotspotsFound: 3, newHotspots: 3, completed: false })
    });
    assert.equal(tap.status, 200);
    assert.equal(tap.data.state.dailyQuest.tasks.find((t) => t.id === 'tap_hotspots').done, true);

    // Complete story + post-story quiz
    const done = await reqJson(`/api/students/${studentId}/stories/${storyId}/progress`, {
      method: 'POST',
      cookie: studentCookie,
      body: JSON.stringify({ pagesRead: 5, hotspotsFound: 5, newHotspots: 0, completed: true, quizScore: 3 })
    });
    assert.equal(done.status, 200);
    assert.ok(done.data.starsAwarded >= 3);
    assert.ok(done.data.newlyUnlockedSticker);
    assert.equal(done.data.newlyUnlockedSticker.id, STORIES[0].rewardSticker.id);
    assert.ok(done.data.state.unlockedStickerIds.includes(STORIES[0].rewardSticker.id));
    assert.equal(done.data.state.dailyQuest.tasks.find((t) => t.id === 'read_story').done, true);
  });

  it('completes Phonics Blending Lab unit, unlocks phonics sticker, and enables Daily Quest bonus claim', async () => {
    const unitId = PHONICS_UNITS[0].id;
    const r = await reqJson(`/api/students/${studentId}/phonics/${unitId}/complete`, {
      method: 'POST',
      cookie: studentCookie,
      body: JSON.stringify({ score: 4, total: 4 })
    });
    assert.equal(r.status, 200);
    assert.ok(r.data.starsAwarded >= 2);
    assert.ok(r.data.newlyUnlockedSticker);
    assert.equal(r.data.state.dailyQuest.allDone, true);
    assert.equal(r.data.state.dailyQuest.canClaimBonus, true);

    // Claim +5 star Daily Quest bonus once (idempotent!)
    const claim1 = await reqJson(`/api/students/${studentId}/quests/claim`, {
      method: 'POST',
      cookie: studentCookie
    });
    assert.equal(claim1.status, 200);
    assert.equal(claim1.data.alreadyClaimed, false);
    assert.equal(claim1.data.starsAwarded, 5);

    const claim2 = await reqJson(`/api/students/${studentId}/quests/claim`, {
      method: 'POST',
      cookie: studentCookie
    });
    assert.equal(claim2.status, 200);
    assert.equal(claim2.data.alreadyClaimed, true);
    assert.equal(claim2.data.starsAwarded, 0);
  });

  it('saves sticker album placements (rejecting locked stickers) and supports interactive pet care', async () => {
    const sw = await reqJson(`/api/students/${studentId}/storyworld`, { cookie: studentCookie });
    const unlockedId = sw.data.storyWorld.unlockedStickerIds[0];

    const save = await reqJson(`/api/students/${studentId}/stickers/scene`, {
      method: 'POST',
      cookie: studentCookie,
      body: JSON.stringify({
        sceneId: 'scene-meadow',
        placements: [
          { uid: 'u1', stickerId: unlockedId, emoji: '🌈', x: 35, y: 40, scale: 1.2, rot: 10 },
          { uid: 'u2', stickerId: 'stk_nonexistent_locked', emoji: '🔒', x: 50, y: 50 }
        ]
      })
    });
    assert.equal(save.status, 200);
    assert.equal(save.data.placements.length, 1);
    assert.equal(save.data.placements[0].stickerId, unlockedId);

    // Interact with pet
    const pet = await reqJson(`/api/students/${studentId}/pet/interact`, {
      method: 'POST',
      cookie: studentCookie,
      body: JSON.stringify({ action: 'feed' })
    });
    assert.equal(pet.status, 200);
    assert.ok(pet.data.speech && pet.data.speech.en);
    assert.ok(pet.data.pet.happiness >= 80);
    assert.ok(pet.data.pet.xp > 0);
  });

  it('includes story-theater and phonics-blender in classroom catalog & hydration', async () => {
    const cat = await reqJson('/api/catalog');
    assert.equal(cat.status, 200);
    const ids = new Set(cat.data.games.map((g) => g.id));
    assert.ok(ids.has('story-theater'));
    assert.ok(ids.has('phonics-blender'));
  });
});
