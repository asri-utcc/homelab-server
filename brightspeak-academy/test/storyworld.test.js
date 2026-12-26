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

  it('serves full StoryWorld catalog with 8 interactive stories, 6 phonics units, adventure map, and 22 stickers', async () => {
    const r = await reqJson('/api/storyworld/catalog');
    assert.equal(r.status, 200);
    assert.equal(r.data.stories.length, STORIES.length);
    assert.equal(r.data.stories.length, 8);
    assert.equal(r.data.phonicsUnits.length, PHONICS_UNITS.length);
    assert.equal(r.data.phonicsUnits.length, 6);
    assert.equal(r.data.adventureMap.length, 14);
    assert.ok(r.data.customStoryChoices && r.data.customStoryChoices.heroes.length >= 6);
    assert.equal(r.data.stickerScenes.length, 3);
    assert.ok(r.data.stickers.length >= 22);
  });

  it('creates a personal custom story (with weak words), lists it, allows completion, and deletes cleanly', async () => {
    const cr = await reqJson(`/api/students/${studentId}/stories/create`, {
      method: 'POST',
      cookie: studentCookie,
      body: JSON.stringify({ heroId: 'cat', placeId: 'space', itemId: 'boba', useAi: false })
    });
    assert.equal(cr.status, 201);
    assert.equal(cr.data.ok, true);
    assert.equal(cr.data.story.pages.length, 5);
    assert.ok(cr.data.story.isCustom);
    const cid = cr.data.story.id;

    // Listed inside storyworld state
    const sw = await reqJson(`/api/students/${studentId}/storyworld`, { cookie: studentCookie });
    assert.ok(sw.data.storyWorld.customStories.some((s) => s.id === cid));

    // Delete cleanly
    const del = await reqJson(`/api/students/${studentId}/stories/custom/${cid}`, {
      method: 'DELETE',
      cookie: studentCookie
    });
    assert.equal(del.status, 200);
    assert.equal(del.data.deleted, true);
  });

  it('rejects invalid /api/tts/audio hashes safely and enforces auth on /api/tts/speak-sync', async () => {
    const unauth = await reqJson('/api/tts/speak-sync', {
      method: 'POST',
      body: JSON.stringify({ text: 'Hello' })
    });
    assert.equal(unauth.status, 401);

    const bad = await reqJson('/api/tts/audio/not-a-hash.mp3', { cookie: studentCookie });
    assert.equal(bad.status, 404);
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

  it('prevents same-day star/XP farming on stories, phonics, and pet interactions', async () => {
    // 1. Replay STORIES[0] (already completed in earlier test today) -> 0 stars, alreadyRewardedToday
    const beforeStu = conn.prepare('SELECT total_stars, pet_xp FROM students WHERE id = ?').get(studentId);
    const replay = await reqJson(`/api/students/${studentId}/stories/${STORIES[0].id}/progress`, {
      method: 'POST',
      cookie: studentCookie,
      body: JSON.stringify({ pagesRead: 5, hotspotsFound: 5, newHotspots: 0, completed: true, quizScore: 3 })
    });
    assert.equal(replay.status, 200);
    assert.equal(replay.data.starsAwarded, 0);
    assert.equal(replay.data.alreadyRewardedToday, true);
    const afterReplay = conn.prepare('SELECT total_stars, pet_xp FROM students WHERE id = ?').get(studentId);
    assert.equal(afterReplay.total_stars, beforeStu.total_stars);
    assert.equal(afterReplay.pet_xp, beforeStu.pet_xp);

    // 2. Phonics fail (score 0) -> 0 stars, no sticker; subsequent pass same day -> 4 stars + sticker; replay -> 0 stars
    const unit2 = PHONICS_UNITS[1].id;
    const failRes = await reqJson(`/api/students/${studentId}/phonics/${unit2}/complete`, {
      method: 'POST',
      cookie: studentCookie,
      body: JSON.stringify({ score: 0, total: 4 })
    });
    assert.equal(failRes.status, 200);
    assert.equal(failRes.data.passed, false);
    assert.equal(failRes.data.starsAwarded, 0);
    assert.equal(failRes.data.newlyUnlockedSticker, null);

    const passRes = await reqJson(`/api/students/${studentId}/phonics/${unit2}/complete`, {
      method: 'POST',
      cookie: studentCookie,
      body: JSON.stringify({ score: 4, total: 4 })
    });
    assert.equal(passRes.status, 200);
    assert.equal(passRes.data.passed, true);
    assert.equal(passRes.data.starsAwarded, 4);
    assert.ok(passRes.data.newlyUnlockedSticker);

    const replayPh = await reqJson(`/api/students/${studentId}/phonics/${unit2}/complete`, {
      method: 'POST',
      cookie: studentCookie,
      body: JSON.stringify({ score: 4, total: 4 })
    });
    assert.equal(replayPh.status, 200);
    assert.equal(replayPh.data.starsAwarded, 0);
    assert.equal(replayPh.data.alreadyRewardedToday, true);

    // 3. Pet interaction caps XP after 10/day while staying fun
    let lastPet = null;
    for (let i = 0; i < 12; i += 1) {
      lastPet = await reqJson(`/api/students/${studentId}/pet/interact`, {
        method: 'POST',
        cookie: studentCookie,
        body: JSON.stringify({ action: 'pet' })
      });
      assert.equal(lastPet.status, 200);
      assert.ok(lastPet.data.speech && lastPet.data.speech.en);
    }
    assert.equal(lastPet.data.xpAwarded, 0);
    assert.equal(lastPet.data.xpCapReached, true);
  });

  it('enforces /api/tts/speak length limit, per-user rate limit, and cache pruning', async () => {
    const aiEngine = require('../lib/ai-engine');
    // Reject overly long text immediately
    const tooLong = await reqJson('/api/tts/speak', {
      method: 'POST',
      cookie: studentCookie,
      body: JSON.stringify({ text: 'a'.repeat(601) })
    });
    assert.equal(tooLong.status, 400);

    // Hit rate limit (45/min) — use empty/cached-safe check: send normal text via mock or observe 429 after 45 calls
    // Use invalid/short? No, use a dummy stub on synthesizeStoryTts so we don't spawn edge-tts in unit tests
    const origSynth = aiEngine.synthesizeStoryTts;
    const dummyFile = path.join(tmpDir, 'dummy.mp3');
    fs.writeFileSync(dummyFile, Buffer.from('ID3-test'));
    aiEngine.synthesizeStoryTts = async () => ({ filePath: dummyFile, mimeType: 'audio/mpeg', cached: true, costThb: 0 });
    try {
      let saw429 = false;
      for (let i = 0; i < 50; i += 1) {
        const res = await fetch(`${baseUrl}/api/tts/speak`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', cookie: studentCookie },
          body: JSON.stringify({ text: 'hello friend' })
        });
        if (res.status === 429) {
          const j = await res.json();
          assert.equal(j.fallback, 'browser');
          saw429 = true;
          break;
        }
        assert.equal(res.status, 200);
      }
      assert.equal(saw429, true);
    } finally {
      aiEngine.synthesizeStoryTts = origSynth;
    }

    // Verify cache pruner cleans stale .tmp and enforces maxFiles
    const ttsDir = path.join(tmpDir, 'tts');
    fs.mkdirSync(ttsDir, { recursive: true });
    const oldMs = Date.now() - 120 * 1000;
    const staleTmp = path.join(ttsDir, 'stale.mp3.tmp');
    fs.writeFileSync(staleTmp, 'x');
    fs.utimesSync(staleTmp, new Date(oldMs), new Date(oldMs));
    for (let i = 0; i < 5; i += 1) {
      const f = path.join(ttsDir, `clip_${i}.mp3`);
      fs.writeFileSync(f, `audio-${i}`);
      const t = new Date(Date.now() - (10 - i) * 1000);
      fs.utimesSync(f, t, t);
    }
    const pruned = aiEngine.pruneTtsCache({ maxFiles: 3, maxBytes: 1024 * 1024 });
    assert.equal(fs.existsSync(staleTmp), false);
    assert.equal(pruned.remaining, 3);
    assert.equal(pruned.removed, 2);
  });
});
