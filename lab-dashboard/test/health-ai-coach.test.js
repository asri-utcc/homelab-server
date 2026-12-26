'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

// Isolated temp DB + offline AI mode so tests never touch production vault or spend quota
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wahid-health-ai-test-'));
process.env.PERSONAL_DB_PATH = path.join(tmpDir, 'personal-vault.db');
process.env.HOMELAB_DATA_DIR = tmpDir;
process.env.HEALTH_AI_OFFLINE = '1';
process.env.VOICE_CALL_TEST = '1';

const personalDb = require('../personal-db-manager');
const weightCoachMod = require('../weight-coach-manager');
const healthAiMod = require('../health-ai-coach');

function seedRealisticData() {
    const db = personalDb.ensureDb();
    personalDb.updateProfile({
        display_name: 'บังยี',
        birth_date: '1992-03-16',
        height_cm: 172,
        weight_kg: 103.2,
        daily_step_goal: 8000,
        sleep_goal_min: 450,
    });

    const today = weightCoachMod.bkkDate();
    const dayTs = (daysAgo, hh, mm) => {
        const d = new Date(Date.parse(`${today}T00:00:00Z`) - daysAgo * 86400000);
        const ymd = d.toISOString().slice(0, 10);
        return Date.parse(`${ymd}T${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:00+07:00`);
    };

    // 5 late short sleep nights (02:00 - 06:15 AM)
    const samples = [];
    for (let i = 0; i < 5; i++) {
        const start = dayTs(i, 2, 15);
        samples.push({
            metric: 'sleep_session',
            ts: start,
            end_ts: start + 255 * 60000,
            value: 255,
            unit: 'min',
            source_app: 'com.xiaomi.wearable',
            metadata: { stages: { deep_min: 55, rem_min: 20, light_min: 165, awake_min: 15 } },
        });
    }
    // Steps: prior week ~12,000/day, recent week ~4,200/day (sharp -65% drop!)
    for (let i = 8; i <= 12; i++) {
        samples.push({ metric: 'steps', ts: dayTs(i, 12, 0), value: 12000, unit: 'count', source_app: 'com.xiaomi.wearable' });
    }
    for (let i = 1; i <= 5; i++) {
        samples.push({ metric: 'steps', ts: dayTs(i, 12, 0), value: 4200, unit: 'count', source_app: 'com.xiaomi.wearable' });
    }
    // Stale heart rate (5 days ago)
    samples.push({ metric: 'heart_rate', ts: dayTs(5, 1, 30), value: 92, unit: 'bpm', source_app: 'com.xiaomi.wearable' });
    personalDb.ingestHealthBatch(samples);

    // Weight & high-cal meals
    weightCoachMod.addWeight({ kg: 103.2, ts: dayTs(1, 7, 30) });
    weightCoachMod.addMeal({
        title: 'ข้าวหมกไก่',
        kcal: 810,
        protein: 44,
        carb: 70,
        fat: 36,
        mealType: 'lunch',
        ts: dayTs(1, 13, 0),
    });
    assert.ok(db);
}

test.before(() => {
    seedRealisticData();
});

test.after(() => {
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (_) {}
});

test('circadian bedtime math handles midnight wrap-around accurately', () => {
    const t2330 = Date.parse('2026-12-25T23:30:00+07:00');
    const t0130 = Date.parse('2026-12-26T01:30:00+07:00');
    const avg = (healthAiMod.toCircadianHour(t2330) + healthAiMod.toCircadianHour(t0130)) / 2;
    assert.equal(healthAiMod.formatCircadianHm(avg), '00:30');

    assert.equal(healthAiMod.isHmInWindow('23:45', '23:30', 35), true);
    assert.equal(healthAiMod.isHmInWindow('00:02', '23:30', 40), true);
    assert.equal(healthAiMod.isHmInWindow('22:00', '23:30', 35), false);
});

test('buildDashboard fuses all sensors and detects real behavioral risks', () => {
    const coach = healthAiMod.createHealthAiCoach();
    const dash = coach.buildDashboard();
    assert.equal(dash.ok, true);
    assert.equal(dash.habits.length, 6);
    assert.ok(dash.exerciseGuides.all.length === 18);
    assert.ok(dash.forensics.sleep.lateNights7d >= 4);
    assert.ok(dash.forensics.sleep.ghrelinRiskPct >= 20);
    assert.ok(dash.forensics.movement.stepTrendPct <= -50);

    const riskIds = new Set(dash.risks.map((r) => r.id));
    assert.ok(riskIds.has('circadian_sleep_trap'), 'should detect late/short sleep trap');
    assert.ok(riskIds.has('step_drop'), 'should detect sharp step drop');
    assert.ok(riskIds.has('muscle_loss_risk'), 'should detect 0 strength workouts');
    assert.ok(riskIds.has('calorie_spike'), 'should detect high-cal meal');
    assert.ok(riskIds.has('sensor_sync_gap'), 'should detect stale HR sensor');

    // Persona check: strictly masculine Wahid butler Thai (no ค่ะ / คะ / นะคะ)
    const textBlob = JSON.stringify(dash.aiAnalysis);
    assert.equal(/(ค่ะ|นะคะ|นะค่ะ)/.test(textBlob), false, 'must never use feminine Thai particles');
    assert.equal(/หมู/.test(textBlob), false, 'must recommend halal foods only (no pork)');
});

test('habits toggle, streak, add & delete work cleanly', () => {
    const coach = healthAiMod.createHealthAiCoach();
    const list1 = coach.listHabits();
    const h0 = list1[0];
    assert.equal(h0.doneToday, false);

    const t1 = coach.toggleHabit({ habitId: h0.id });
    assert.equal(t1.done, true);
    assert.equal(t1.habits.find((x) => x.id === h0.id).streak, 1);

    const added = coach.addHabit({ title: 'งดชาเย็น 7 วัน', icon: '🍵' });
    assert.equal(added.ok, true);
    assert.equal(added.habits.length, 7);

    assert.equal(coach.deleteHabit(added.id), true);
    assert.equal(coach.listHabits().length, 6);
});

test('Craving SOS returns halal low-cal swaps and logs intervention', async () => {
    const coach = healthAiMod.createHealthAiCoach();
    const res = await coach.cravingSos({ craving: 'ข้าวเหนียวทุเรียน' });
    assert.equal(res.ok, true);
    assert.ok(res.swaps.length >= 1);
    assert.equal(res.breathingProtocol.inhaleSec, 4);
    assert.equal(res.breathingProtocol.holdSec, 7);
    assert.equal(res.breathingProtocol.exhaleSec, 8);
    assert.equal(/หมู/.test(JSON.stringify(res)), false);
});

test('proactive outbound call engine respects driving guard, cooldown, and calls voiceCall', async () => {
    const calls = [];
    const tgSent = [];
    let driving = true;
    const mockVoiceCall = {
        async triggerOutboundCall(payload) {
            calls.push(payload);
            return { ok: true, action: 'incoming_call', callId: `vc_test_${calls.length}` };
        },
    };
    const mockMap = { drivingHint: () => ({ driving }) };
    const coach = healthAiMod.createHealthAiCoach({
        getVoiceCall: () => mockVoiceCall,
        personalMap: mockMap,
        telegramSender: (html) => { tgSent.push(html); return { ok: true }; },
    });

    // 1. Driving guard suppresses automatic phone call
    const deferred = await coach.dispatchIntervention({
        triggerKey: 'stepRescue',
        channel: 'call',
        title: 'เตือนเดิน',
        message: 'ออกไปเดินกันครับ',
    });
    assert.equal(deferred.status, 'deferred_driving');
    assert.equal(calls.length, 0);

    // 2. When not driving, bedtimeGuard fires outbound call via voiceCall
    driving = false;
    const bedtimeTs = Date.parse(`${weightCoachMod.bkkDate()}T23:35:00+07:00`);
    const tick1 = await coach.tickInterventions(bedtimeTs);
    assert.ok(tick1.fired.some((x) => x.key === 'bedtimeGuard'));
    assert.equal(calls.length, 1);
    assert.equal(calls[0].category, 'healthAnomaly');
    assert.equal(calls[0].bypassQuietHours, true);

    // 3. Running tick again on the same day deduplicates (no spam)
    const tick2 = await coach.tickInterventions(bedtimeTs + 60000);
    assert.equal(tick2.fired.length, 0);
    assert.equal(calls.length, 1);

    // 4. Manual callUserNow bypasses cooldown and calls immediately
    const manual = await coach.callUserNow({ reason: 'craving_sos' });
    assert.equal(manual.ok, true);
    assert.equal(calls.length, 2);
    assert.ok(tgSent.length >= 1, 'Telegram mirror should fire');

    // 5. Telegram daily digest
    const dig = await coach.sendTelegramDigest();
    assert.equal(dig.ok, true);
    assert.ok(tgSent[tgSent.length - 1].includes('Metabolic Readiness'));
});

test('onMealLogged hook triggers late-night & calorie overrun warnings and voice tool integrates', async () => {
    const pushes = [];
    const mockPush = { emitNativeNotification: (p) => { pushes.push(p); return { ok: true }; } };
    let coachRef = null;
    const wc = weightCoachMod.createWeightCoachManager({ pushManager: mockPush, getHealthCoach: () => coachRef });
    coachRef = healthAiMod.createHealthAiCoach({
        pushManager: mockPush,
        weightCoach: wc,
        telegramSender: () => ({ ok: true }),
    });

    // Log a late huge meal -> triggers both lateNightEatGuard & calorieOverrun
    const lateTs = Date.parse(`${weightCoachMod.bkkDate()}T22:15:00+07:00`);
    const bigMeal = weightCoachMod.addMeal({ title: 'โรตีมะตะบะและชาชัก', kcal: 2400, protein: 35, carb: 260, fat: 110, ts: lateTs });
    await coachRef.onMealLogged(bigMeal);

    const logs = coachRef.listInterventions(10);
    assert.ok(logs.some((l) => l.triggerKey === 'lateNightEatGuard'));
    assert.ok(logs.some((l) => l.triggerKey === 'calorieOverrun'));

    // Voice tool new actions
    const aiTool = await wc.tool({ action: 'ai_coach' });
    assert.equal(aiTool.ok, true);
    assert.equal(typeof aiTool.readinessScore, 'number');

    const habTool = await wc.tool({ action: 'habits' });
    assert.equal(habTool.ok, true);
    assert.equal(habTool.total, 6);

    const logHab = await wc.tool({ action: 'log_habit', habit_key: 'water_before_meal' });
    assert.equal(logHab.ok, true);
    assert.equal(logHab.done, true);
});
