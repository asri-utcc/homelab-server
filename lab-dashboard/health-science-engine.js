'use strict';

/**
 * health-science-engine.js
 * -----------------------------------------------------------------------------
 * Wahid Bio-OS v3.0 — Global Evidence-Based Weight Loss & Behavioral Science Engine
 *
 * Implements peer-reviewed clinical & behavioral frameworks (2019–2026):
 *  1. NIDDK / Kevin Hall Dynamic Energy Balance & Adaptive Thermogenesis + MATADOR Diet Breaks
 *     (Hall et al. NIH/NIDDK; Byrne et al. MATADOR; Poon et al. Nutrition Reviews meta-analysis)
 *  2. Chrononutrition, Circadian Alignment & Early Time-Restricted Eating (eTRE)
 *     (2024–2025 clinical trials on SCN/peripheral clocks, insulin sensitivity & ghrelin rhythms)
 *  3. Natural Endogenous GLP-1, Protein Leverage Hypothesis, Food Sequencing & Pre-Meal Water
 *     (Hall NIH UPF RCT +508 kcal/day; Food Order fiber->protein->carbs -20–35% glucose iAUC;
 *      Davy 500mL pre-meal water preload RCT; Postprandial GLUT4 walking trials)
 *  4. Behavioral Psychology & Relapse Prevention (CBT-OB, Implementation Intentions "If-Then",
 *     Urge Surfing mindfulness, Abstinence Violation Effect / Lapse-vs-Relapse guard)
 *  5. Resistance Training Lean-Mass Preservation (Binmahfoz et al. 2025 BMJ meta-analysis),
 *     Zone 2 VT1 Talk-Test Consensus (2025 IJSPP), NEAT Thermogenesis, & 4x Knee Load Relief
 */

const TZ_OFFSET_MS = 7 * 3600000;

function round(v, d = 0) {
    if (v == null || !Number.isFinite(Number(v))) return null;
    const p = 10 ** d;
    return Math.round(Number(v) * p) / p;
}
function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
}
function bkkHourFloat(ts = Date.now()) {
    const d = new Date(ts + TZ_OFFSET_MS);
    return d.getUTCHours() + d.getUTCMinutes() / 60;
}
function addDays(date, n) {
    return new Date(Date.parse(`${date}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
}
function bkkDate(ts = Date.now()) {
    return new Date(ts + TZ_OFFSET_MS).toISOString().slice(0, 10);
}
function hmToFloat(hm, def = 23.5) {
    if (!/^\d{2}:\d{2}$/.test(String(hm || ''))) return def;
    const [h, m] = String(hm).split(':').map(Number);
    return h + m / 60;
}
function floatToHm(h) {
    const norm = ((h % 24) + 24) % 24;
    const hh = Math.floor(norm);
    const mm = Math.round((norm - hh) * 60) % 60;
    return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

// ── 1. NIDDK / Kevin Hall Dynamic Trajectory, Metabolic Adaptation & Knee Load ─
function computeHallDynamicModel({
    currentKg = 103.2,
    startKg = 104,
    goalKg = 80,
    heightCm = 172,
    age = 34,
    sex = 'male',
    activityFactor = 1.375,
    targetKcal = 1920,
    deficitKcal = 750,
    bmr = 1940,
    tdee = 2670,
    startDate = bkkDate(),
    date = bkkDate(),
    weights = [],
    stepGoal = 7500,
} = {}) {
    const cur = Math.max(40, Number(currentKg) || 100);
    const start = Math.max(cur, Number(startKg) || cur);
    const goal = Math.max(45, Math.min(cur, Number(goalKg) || 80));
    const hCm = Math.max(130, Number(heightCm) || 172);
    const yrs = Math.max(18, Number(age) || 34);
    const act = Math.max(1.15, Math.min(1.9, Number(activityFactor) || 1.375));
    const intake = Math.max(1200, Number(targetKcal) || 1900);

    const calcBmr = (kg) => (10 * kg + 6.25 * hCm - 5 * yrs + (sex === 'female' ? -161 : 5));
    const baselineBmr = Number(bmr) || calcBmr(cur);
    const baselineTdee = Number(tdee) || baselineBmr * act;

    // Hall Dynamic Weekly Simulation:
    // Energy density of weight loss in adults with BMI >= 30 is ~7,700 kcal/kg initially,
    // rising slightly as lean fraction shifts; TDEE declines both from lower mass AND
    // ~10-12% adaptive thermogenesis (attenuated by ~50 kcal/day with MATADOR diet breaks).
    const maxWeeks = 78;
    const continuousCurve = [];
    const matadorCurve = [];

    let wCont = cur;
    let wMat = cur;
    let contGoalWeek = null;
    let matGoalWeek = null;

    for (let wk = 0; wk <= maxWeeks; wk++) {
        const dStr = addDays(date, wk * 7);
        if (wk % 2 === 0 || wk === maxWeeks || (wCont <= goal && contGoalWeek == null)) {
            continuousCurve.push({ week: wk, date: dStr, kg: round(wCont, 1) });
        }
        if (wk % 2 === 0 || wk === maxWeeks || (wMat <= goal && matGoalWeek == null)) {
            matadorCurve.push({ week: wk, date: dStr, kg: round(wMat, 1) });
        }
        if (wCont <= goal && contGoalWeek == null) contGoalWeek = wk;
        if (wMat <= goal && matGoalWeek == null) matGoalWeek = wk;
        if (contGoalWeek != null && matGoalWeek != null && wk >= Math.max(contGoalWeek, matGoalWeek) + 4) break;

        // Continuous energy restriction step (with metabolic adaptation up to ~125 kcal/day)
        const massTdeeCont = calcBmr(wCont) * act;
        const adaptDropCont = Math.min(130, Math.max(0, (cur - wCont) * 5.5 + Math.min(wk, 16) * 2.5));
        const effTdeeCont = massTdeeCont - adaptDropCont;
        const dailyDefCont = Math.max(120, effTdeeCont - intake);
        const kcalPerKgCont = wCont > 88 ? 7700 : 7950;
        if (wCont > goal) {
            wCont = Math.max(goal, wCont - (dailyDefCont * 7) / kcalPerKgCont);
        }

        // MATADOR Intermittent Diet-Break step: 6 weeks cut + 1 week maintenance (attenuates adaptation ~50 kcal/day)
        const isDietBreakWeek = wk > 0 && (wk % 7 === 0);
        const massTdeeMat = calcBmr(wMat) * act;
        const adaptDropMat = Math.max(0, Math.min(75, (cur - wMat) * 3.0 + (isDietBreakWeek ? -25 : 15)));
        const effTdeeMat = massTdeeMat - adaptDropMat;
        if (!isDietBreakWeek && wMat > goal) {
            const dailyDefMat = Math.max(140, effTdeeMat - intake);
            const kcalPerKgMat = wMat > 88 ? 7700 : 7900;
            wMat = Math.max(goal, wMat - (dailyDefMat * 7) / kcalPerKgMat);
        }
    }

    // Current diet duration & MATADOR diet-break recommendation
    const daysInProgram = Math.max(0, Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${startDate || date}T00:00:00Z`)) / 86400000));
    const weeksInProgram = Math.floor(daysInProgram / 7);
    const lostSoFar = Math.max(0, round(start - cur, 1));
    const toGoKg = Math.max(0, round(cur - goal, 1));

    // Scale Noise & Plateau Detection using 7d EWMA vs 14d trend
    const pts = Array.isArray(weights) ? weights : [];
    const last14 = pts.slice(-14);
    let plateauStatus = 'active_loss';
    let plateauMessage = 'ระบบกำลังติดตามแนวโน้ม 7 วัน (EWMA) เพื่อตัดสัญญาณรบกวนจากน้ำและไกลโคเจน (±0.8 กก.) ครับ';
    let scaleNoiseKg = 0;

    if (pts.length >= 2) {
        const last = pts[pts.length - 1];
        scaleNoiseKg = round((last.kg || cur) - (last.trend || cur), 2);
    }
    if (last14.length >= 6) {
        const firstT = last14[0].trend;
        const lastT = last14[last14.length - 1].trend;
        const delta14 = round(lastT - firstT, 2);
        if (delta14 >= -0.15) {
            plateauStatus = 'plateau_detected';
            plateauMessage = `น้ำหนักแนวโน้มคงที่ตลอด 14 วัน (${delta14 >= 0 ? '+' : ''}${delta14} กก.) — แนะนำตรวจ 3 จุด: ก้าวเดิน NEAT ที่ตกลง, น้ำมัน/เครื่องดื่มแฝง หรือพักกินเท่า TDEE 7 วัน (MATADOR Diet Break)`;
        } else if (delta14 <= -1.8) {
            plateauStatus = 'fast_loss';
            plateauMessage = `ลดเร็วมาก (${delta14} กก./14 วัน) — ระวังเสียกล้ามเนื้อครับ ต้องกินโปรตีนให้ถึงเป้าและเล่นเวท 2–3 วัน/สัปดาห์`;
        } else {
            plateauStatus = 'optimal_loss';
            plateauMessage = `แนวโน้มลดดีมาก (${delta14} กก./14 วัน) อยู่ในช่วงทอง 0.5–1.0% ของน้ำหนักตัว/สัปดาห์ รักษากล้ามเนื้อได้เยี่ยมครับ`;
        }
    } else if (Math.abs(scaleNoiseKg) >= 0.4) {
        plateauMessage = scaleNoiseKg > 0
            ? `ตาชั่งวันนี้เด้งขึ้น +${scaleNoiseKg} กก. จากเส้นแนวโน้ม — ส่วนใหญ่เป็นน้ำ/เกลือ/ไกลโคเจน ไม่ใช่ไขมันเพิ่มขึ้น อย่าตื่นตระหนกครับ`
            : `ตาชั่งวันนี้ต่ำกว่าแนวโน้ม ${scaleNoiseKg} กก. — สัญญาณดีมาก รักษาจังหวะนี้ต่อครับ`;
    }

    const adaptiveEstimateKcal = Math.round(Math.min(130, lostSoFar * 5.2 + Math.min(weeksInProgram, 12) * 2.5));
    const dietBreakRecommended = weeksInProgram >= 6 && (plateauStatus === 'plateau_detected' || weeksInProgram % 8 === 0);
    const nextDietBreakWeek = weeksInProgram < 6 ? 6 : Math.ceil((weeksInProgram + 1) / 7) * 7;

    // Biomechanical Knee Joint Load Savings (Messier et al. 4x compressive force multiplier per step)
    const kneeLoadSavedPerStepKg = round(lostSoFar * 4, 1);
    const kneeLoadTotalAtGoalPerStepKg = round(Math.max(0, start - goal) * 4, 1);
    const kneeLoadRemainingReliefPerStepKg = round(toGoKg * 4, 1);
    const dailyTonsSavedAtGoal = round((kneeLoadTotalAtGoalPerStepKg * Math.max(4000, Number(stepGoal) || 7500)) / 1000, 0);

    // Goal-weight projected TDEE (for long-term maintenance education)
    const goalMaintenanceKcal = Math.round(calcBmr(goal) * act);

    return {
        modelName: 'NIDDK / Hall Dynamic Energy Balance + MATADOR',
        currentKg: round(cur, 1),
        goalKg: round(goal, 1),
        toGoKg,
        baselineBmr: Math.round(baselineBmr),
        baselineTdee: Math.round(baselineTdee),
        adaptiveThermogenesisKcal: adaptiveEstimateKcal,
        effectiveTdeeNow: Math.round(baselineTdee - adaptiveEstimateKcal),
        goalMaintenanceKcal,
        scaleNoiseBandKg: 0.8,
        scaleNoiseKg,
        plateauStatus,
        plateauMessage,
        weeksInProgram,
        dietBreak: {
            recommendedNow: dietBreakRecommended,
            nextRecommendedWeek: nextDietBreakWeek,
            protocol: 'กินเท่าค่าบำรุง (Maintenance TDEE) 7–10 วันทุกๆ 6–8 สัปดาห์ โดยยังคุมโปรตีนสูงเท่าเดิม',
            scienceBenefit: 'งานวิจัย MATADOR & Poon Meta-Analysis ชี้ว่าช่วยชะลอการตกของระบบเผาผลาญ ~50 kcal/วัน และลดอาการตบะแตกได้ดีมาก',
            maintenanceKcal: Math.round(baselineTdee - adaptiveEstimateKcal),
        },
        projections: {
            continuousWeeksToGoal: contGoalWeek,
            continuousEta: contGoalWeek != null ? addDays(date, contGoalWeek * 7) : null,
            matadorWeeksToGoal: matGoalWeek,
            matadorEta: matGoalWeek != null ? addDays(date, matGoalWeek * 7) : null,
            continuousCurve,
            matadorCurve,
        },
        kneeRelief: {
            savedPerStepKg: kneeLoadSavedPerStepKg,
            remainingPerStepKg: kneeLoadRemainingReliefPerStepKg,
            totalAtGoalPerStepKg: kneeLoadTotalAtGoalPerStepKg,
            dailyTonsAtGoal: dailyTonsSavedAtGoal,
            summary: `ลดทุก 1 กก. ลดแรงกดข้อเข่าได้ ~4 กก./ก้าว — ถึงเป้า ${goal} กก. เข่าจะเบาลง ${kneeLoadTotalAtGoalPerStepKg} กก./ก้าว (ลดแรงกระแทก ~${dailyTonsSavedAtGoal.toLocaleString()} ตัน/วัน)`,
        },
    };
}

// ── 2. Chrononutrition, eTRE Window & Live 24h Hormone Waves ────────────────
function computeChrononutritionProfile({
    nowTs = Date.now(),
    sleep = {},
    coachSettings = {},
    weightSettings = {},
    mealsToday = [],
    fastingToday = false,
} = {}) {
    const nowHour = bkkHourFloat(nowTs);
    const targetBedHour = hmToFloat(coachSettings.bedtimeTarget || '23:30', 23.5);
    // Ideal eating cutoff is >= 3 hours before target sleep (or 20:30 max) for melatonin/insulin alignment
    const kitchenCloseHour = fastingToday
        ? hmToFloat('21:30', 21.5)
        : Math.min(20.5, ((targetBedHour - 3 + 24) % 24));
    const windowHours = fastingToday ? 8 : 10;
    const firstMealHour = fastingToday ? 17.7 : Math.max(7.0, kitchenCloseHour - windowHours);
    const peakInsulinStart = Math.max(7.5, firstMealHour);
    const peakInsulinEnd = Math.min(15.5, firstMealHour + 6.5);
    const melatoninOnsetHour = (targetBedHour - 1.5 + 24) % 24;
    const caffeineCutoffHour = (targetBedHour - 9 + 24) % 24;

    const ghrelinBoost = clamp((sleep.ghrelinRiskPct || 0) / 100, 0, 0.45);
    const sleepDebt = Number(sleep.sleepDebtHours7d || 0);

    // 24-hour hormone curve array (hourly 0..23)
    const curves24h = [];
    for (let h = 0; h < 24; h++) {
        // Melatonin peaks around 02:00–03:30, minimal 09:00–20:00
        const melDist = Math.min(Math.abs(h - 2.5), 24 - Math.abs(h - 2.5));
        const melatonin = Math.round(clamp(100 * Math.exp(-(melDist * melDist) / 14), 4, 98));

        // Cortisol awakening response peaks 07:30–08:30, declines to nadir at 23:00
        const cortDist = Math.min(Math.abs(h - 8.0), 24 - Math.abs(h - 8.0));
        const stressBase = sleepDebt > 8 ? 14 : sleepDebt > 4 ? 7 : 0;
        const cortisol = Math.round(clamp(16 + stressBase + 76 * Math.exp(-(cortDist * cortDist) / 18), 10, 98));

        // Insulin sensitivity peaks 08:30–13:30, drops sharply after 20:00 (melatonin suppresses beta cells)
        const insDist = Math.min(Math.abs(h - 11.0), 24 - Math.abs(h - 11.0));
        const insulinSensitivity = Math.round(clamp(22 + 74 * Math.exp(-(insDist * insDist) / 28) - (melatonin > 40 ? 18 : 0), 14, 96));

        // Ghrelin hunger peaks around 08:00, 12:30, 18:30 + late-night surge if sleep-deprived
        const g1 = 42 * Math.exp(-((h - 8) ** 2) / 5);
        const g2 = 52 * Math.exp(-((h - 12.5) ** 2) / 5);
        const g3 = 56 * Math.exp(-((h - 18.5) ** 2) / 6);
        const lateSurge = (h >= 21 || h <= 3) ? (22 + ghrelinBoost * 95) : (ghrelinBoost * 32);
        const ghrelin = Math.round(clamp(16 + g1 + g2 + g3 + lateSurge, 12, 99));

        // Fat oxidation peaks during deep overnight fast (02:00–07:00) & moderate late afternoon
        const fatDist = Math.min(Math.abs(h - 5.0), 24 - Math.abs(h - 5.0));
        const fatOxidation = Math.round(clamp(28 + 64 * Math.exp(-(fatDist * fatDist) / 22), 20, 95));

        curves24h.push({ hour: h, melatonin, cortisol, insulinSensitivity, ghrelin, fatOxidation });
    }

    // Current biological phase
    let phaseKey = 'insulin_peak';
    let phaseTitle = 'ช่วงทองความไวอินซูลิน (Peak Metabolic Window)';
    let phaseAdvice = 'ร่างกายจัดการแป้งและโปรตีนได้ดีที่สุดในวันนี้ — เหมาะกินมื้อหลักโปรตีนสูงและคาร์บเชิงซ้อนครับ';
    let phaseColor = '#10D998';
    let minutesToKitchenClose = null;

    if (nowHour >= kitchenCloseHour || nowHour < 5.5) {
        phaseKey = 'kitchen_closed';
        phaseTitle = 'โซนปิดครัว & เตรียมหลั่งเมลาโทนิน (Fat-Burn Fasting)';
        phaseAdvice = 'ความไวอินซูลินลดลง ~35–45% การกินแป้ง/หวานตอนนี้จะเก็บเป็นไขมันช่องท้องไวมาก ดื่มได้เฉพาะน้ำเปล่าหรือชาไม่หวานครับ';
        phaseColor = '#F44F6D';
    } else if (nowHour < firstMealHour) {
        phaseKey = 'morning_fast';
        phaseTitle = 'โซนเผาผลาญไขมันตอนเช้า (Morning Lipolysis)';
        phaseAdvice = 'ดื่มน้ำเปล่า 500 มล. รับแสงแดดเช้า 10 นาที เพื่อรีเซ็ตนาฬิกาชีวภาพ (SCN) ให้คืนนี้หลับง่ายขึ้นครับ';
        phaseColor = '#38BDF8';
    } else if (nowHour >= peakInsulinStart && nowHour <= peakInsulinEnd) {
        phaseKey = 'insulin_peak';
        phaseTitle = 'ช่วงทองเผาผลาญ & ความไวอินซูลินสูงสุด';
        phaseAdvice = 'จัดโปรตีน 35–45 ก. + ผักก่อนข้าวในมื้อนี้ ร่างกายใช้พลังงานคุ้มที่สุดและคุมหิวตอนเย็นได้ยาวครับ';
        phaseColor = '#10D998';
        minutesToKitchenClose = Math.round((kitchenCloseHour - nowHour) * 60);
    } else {
        phaseKey = 'evening_taper';
        phaseTitle = 'ช่วงลดคาร์บก่อนปิดครัว (Evening Taper)';
        phaseAdvice = `ควรจบมื้อเย็นก่อน ${floatToHm(kitchenCloseHour)} น. เน้นโปรตีนลีน+ผัก ตักข้าวให้น้อยลง และเดินย่อย 15 นาทีหลังกินครับ`;
        phaseColor = '#F5B041';
        minutesToKitchenClose = Math.round((kitchenCloseHour - nowHour) * 60);
    }

    // Check if user's actual meals today violated kitchen close
    const lateMealsToday = (mealsToday || []).filter((m) => m.time >= floatToHm(kitchenCloseHour) || m.time < '04:00');
    const avgBedCirc = sleep.avgCircadianBed;
    const socialJetlagHours = avgBedCirc != null ? round(Math.max(0, avgBedCirc - (targetBedHour < 14 ? targetBedHour + 24 : targetBedHour)), 1) : 0;

    return {
        nowHour: round(nowHour, 2),
        nowHm: floatToHm(nowHour),
        phaseKey,
        phaseTitle,
        phaseAdvice,
        phaseColor,
        minutesToKitchenClose,
        windows: {
            firstMealHm: floatToHm(firstMealHour),
            peakInsulinRange: `${floatToHm(peakInsulinStart)}–${floatToHm(peakInsulinEnd)}`,
            caffeineCutoffHm: floatToHm(caffeineCutoffHour),
            kitchenCloseHm: floatToHm(kitchenCloseHour),
            melatoninOnsetHm: floatToHm(melatoninOnsetHour),
            targetBedHm: floatToHm(targetBedHour),
            eatingWindowHours: windowHours,
        },
        socialJetlagHours,
        lateMealsTodayCount: lateMealsToday.length,
        curves24h,
        phaseResetPlan: socialJetlagHours >= 1.5
            ? `เวลานอนจริงช้ากว่าเป้า ${socialJetlagHours} ชม. — สูตร Phase-Advance: ขยับเวลานอนเร็วขึ้นทีละ 30 น. ทุก 2 คืน + รับแสงแดดเช้า 10 น. + งดคาเฟอีนหลัง ${floatToHm(caffeineCutoffHour)} น.`
            : 'นาฬิกาชีวภาพใกล้เคียงเป้าหมายแล้ว รักษาเวลาตื่นให้คงที่ทุกวันแม้เสาร์-อาทิตย์ครับ',
    };
}

// ── 3. Natural Endogenous GLP-1, Protein Leverage, Food Order & Anti-UPF ────
const UPF_KEYWORDS = /ทอด|ปาท่องโก๋|โรตี|ชานม|ชาเย็น|ชาชัก|น้ำอัดลม|เค้ก|โดนัท|ขนมปังขาว|มาม่า|บะหมี่กึ่ง|ไส้กรอก|ลูกชิ้น|เฟรนช์ฟราย|ข้าวเหนียวทุเรียน|กะทิ|ไอศกรีม|ไอติม|เบเกอรี่|ขนมหวาน|หวาน|ครีมเทียม|พิซซ่า|เบอร์เกอร์/i;
const WHOLE_KEYWORDS = /ต้ม|นึ่ง|ย่าง|อบ|ลวก|สลัด|ผัก|ไข่ต้ม|อกไก่|ปลากะพง|ปลาทู|ปลาแซลมอน|ปลาเผา|เกาเหลา|ต้มยำน้ำใส|แกงส้ม|แกงเลียง|โยเกิร์ต|ถั่ว|ฝรั่ง|แอปเปิล/i;

function classifyMealQuality(meal) {
    const title = String(meal.title || '');
    const kcal = Number(meal.kcal || 0);
    const protein = Number(meal.protein || 0);
    const fat = Number(meal.fat || 0);
    const fiber = Number(meal.fiber || 0);
    const protPctKcal = kcal > 0 ? (protein * 400) / kcal : 0;

    const isUpf = UPF_KEYWORDS.test(title) || (kcal >= 600 && protPctKcal < 16 && fat >= 25);
    const isWhole = !isUpf && (WHOLE_KEYWORDS.test(title) || protPctKcal >= 26 || fiber >= 6);
    const level = isUpf ? 'ultra_processed' : isWhole ? 'whole_food' : 'moderate';

    // Satiety score 1..100 based on Protein Leverage + Fiber + Moderate Kcal Density
    let satiety = 50;
    if (protein >= 30) satiety += 22;
    else if (protein >= 20) satiety += 12;
    else if (protein < 10) satiety -= 15;
    if (fiber >= 6) satiety += 14;
    else if (fiber >= 3) satiety += 6;
    if (isWhole) satiety += 12;
    if (isUpf) satiety -= 24;
    if (kcal > 750) satiety -= 10;

    return {
        level,
        labelTh: level === 'whole_food' ? 'อาหารธรรมชาติอิ่มนาน' : level === 'ultra_processed' ? 'เสี่ยง UPF / แคลหนาแน่น' : 'ปานกลาง',
        satietyScore: clamp(Math.round(satiety), 15, 98),
        proteinSharePct: Math.round(protPctKcal),
    };
}

function computeGlp1SatietyEngine({
    eaten = {},
    targets = {},
    mealsToday = [],
    recentMeals = [],
    waterMl = 0,
    habits = [],
    steps = 0,
    stepGoal = 7500,
    nowTs = Date.now(),
} = {}) {
    const hourNow = bkkHourFloat(nowTs);
    const targetProt = Math.max(60, Number(targets.protein) || 128);
    const targetFiber = Math.max(15, Number(targets.fiber) || 30);
    const targetWater = Math.max(1500, Number(targets.waterMl) || 3000);

    const protRatio = clamp((Number(eaten.protein) || 0) / targetProt, 0, 1.2);
    const fiberRatio = clamp((Number(eaten.fiber) || 0) / targetFiber, 0, 1.2);
    const waterRatio = clamp((Number(waterMl) || 0) / targetWater, 0, 1.2);

    const habitDone = (key) => (habits || []).some((h) => h.key === key && h.doneToday);
    const foodOrderDone = habitDone('protein_first');
    const waterPreloadDone = habitDone('water_before_meal');
    const postMealWalkDone = habitDone('walk_after_dinner');

    // Audit today's meals (or recent meals if none today yet)
    const mealAudits = (mealsToday || []).map((m) => ({
        id: m.id,
        title: m.title,
        kcal: m.kcal,
        protein: m.protein,
        ...classifyMealQuality(m),
    }));
    const upfCountToday = mealAudits.filter((m) => m.level === 'ultra_processed').length;
    const wholeCountToday = mealAudits.filter((m) => m.level === 'whole_food').length;
    const avgMealSatiety = mealAudits.length
        ? Math.round(mealAudits.reduce((a, m) => a + m.satietyScore, 0) / mealAudits.length)
        : null;

    // 5 Pillar Sub-scores (0–100)
    const proteinLeverageScore = Math.round(clamp(
        (mealsToday.length === 0 && hourNow < 11) ? 55 : protRatio * 100,
        15, 100
    ));
    const foodOrderScore = Math.round(clamp(
        (foodOrderDone ? 65 : 25) + fiberRatio * 35,
        15, 100
    ));
    const waterPreloadScore = Math.round(clamp(
        (waterPreloadDone ? 45 : 10) + waterRatio * 55,
        10, 100
    ));
    const antiUpfScore = mealAudits.length
        ? Math.round(clamp(70 + wholeCountToday * 15 - upfCountToday * 30, 15, 100))
        : 65;
    const glut4WalkScore = Math.round(clamp(
        (postMealWalkDone ? 45 : 10) + clamp(steps / Math.max(1, stepGoal), 0, 1) * 55,
        10, 100
    ));

    const glp1Score = Math.round(
        proteinLeverageScore * 0.30 +
        foodOrderScore * 0.22 +
        waterPreloadScore * 0.18 +
        antiUpfScore * 0.16 +
        glut4WalkScore * 0.14
    );

    const status = glp1Score >= 72 ? 'optimal' : glp1Score >= 48 ? 'building' : 'low';
    const nextProtMealG = Math.max(25, Math.min(45, Math.round((targetProt - (eaten.protein || 0)) / Math.max(1, mealsToday.length >= 2 ? 1 : 2))));

    return {
        score: glp1Score,
        status,
        grade: glp1Score >= 80 ? 'A' : glp1Score >= 65 ? 'B' : glp1Score >= 45 ? 'C' : 'D',
        pillars: {
            proteinLeverage: proteinLeverageScore,
            foodOrder: foodOrderScore,
            waterPreload: waterPreloadScore,
            antiUpf: antiUpfScore,
            glut4Walk: glut4WalkScore,
        },
        avgMealSatiety,
        upfCountToday,
        mealAudits,
        nextMealProteinTargetG: nextProtMealG,
        preMealProtocol: [
            { step: 1, key: 'water', title: 'ดื่มน้ำเปล่า 300–500 มล. ก่อนกิน 15–30 นาที', science: 'Davy RCT: ลดแคลอรีมื้อนั้นอัตโนมัติและลดน้ำหนักได้เพิ่ม ~2 กก./12 สัปดาห์', done: waterPreloadDone },
            { step: 2, key: 'fiber', title: 'กินผัก/ใยอาหารคำแรกก่อนเสมอ', science: 'สร้างเจลใยอาหารเคลือบลำไส้ ชะลอการดูดซึมน้ำตาล', done: foodOrderDone },
            { step: 3, key: 'protein', title: `จัดโปรตีนให้ได้ ~${nextProtMealG} ก. ก่อนตักข้าว`, science: 'Protein Leverage + กระตุ้นฮอร์โมนอิ่ม GLP-1 & PYY ธรรมชาติ ลดกราฟน้ำตาล -25%', done: foodOrderDone },
            { step: 4, key: 'walk', title: 'เดินย่อยเบาๆ 10–15 นาทีหลังกินเสร็จ', science: 'กล้ามเนื้อเปิดประตู GLUT4 ดึงน้ำตาลไปเผาทันทีโดยไม่ต้องพึ่งอินซูลินสูง', done: postMealWalkDone },
        ],
        summary: glp1Score >= 70
            ? 'ฮอร์โมนอิ่ม GLP-1 ธรรมชาติทำงานดีมากครับ คุมหิวระหว่างมื้อได้นิ่ง'
            : `เติมน้ำก่อนมื้อ + จัดโปรตีนมื้อหน้า ~${nextProtMealG} ก. และกินผัก/เนื้อก่อนข้าว จะช่วยปลุกฮอร์โมนอิ่ม GLP-1 ธรรมชาติทันทีครับ`,
    };
}

// ── 4. Zone 2 Fat-Oxidation (2025 Consensus) & NEAT Deficit Calculator ──────
function computeZone2AndNeat({
    age = 34,
    restingHr = null,
    weightKg = 103.2,
    recent7dAvgSteps = 0,
    prior7dAvgSteps = 0,
    todaySteps = 0,
    stepGoal = 7500,
    workouts7d = 0,
    workoutTargetPerWeek = 3,
} = {}) {
    const yrs = Math.max(18, Number(age) || 34);
    const hrMax = Math.round(208 - 0.7 * yrs); // Tanaka formula (more accurate than 220-age)
    const rhr = restingHr && restingHr >= 45 && restingHr <= 110 ? Math.round(restingHr) : null;

    // Karvonen HRR 60-70% when RHR known, else 65-75% Tanaka HRmax
    const zone2Low = rhr ? Math.round(rhr + (hrMax - rhr) * 0.58) : Math.round(hrMax * 0.64);
    const zone2High = rhr ? Math.round(rhr + (hrMax - rhr) * 0.70) : Math.round(hrMax * 0.74);

    // NEAT step burn scales with body weight (~0.055 kcal/step at 103 kg; ~0.04 at 75 kg)
    const kcalPerStep = round(0.00053 * Math.max(50, Number(weightKg) || 90), 5);
    const todayStepKcal = Math.round((Number(todaySteps) || 0) * kcalPerStep);
    const goalStepKcal = Math.round((Number(stepGoal) || 7500) * kcalPerStep);
    const stepDrop = prior7dAvgSteps > 0 ? Math.max(0, prior7dAvgSteps - recent7dAvgSteps) : 0;
    const hiddenNeatLossKcalDay = Math.round(stepDrop * kcalPerStep);
    const hiddenNeatLossKcalWeek = hiddenNeatLossKcalDay * 7;

    const muscleProtection = workouts7d >= workoutTargetPerWeek
        ? { status: 'optimal', label: 'เกราะป้องกันกล้ามเนื้อเต็ม 100%', note: `เวทครบ ${workouts7d}/${workoutTargetPerWeek} ครั้งสัปดาห์นี้ — ไขมันลดโดยไม่เสียมวลกล้ามเนื้อ` }
        : workouts7d > 0
            ? { status: 'partial', label: `กำลังสร้างเกราะ (${workouts7d}/${workoutTargetPerWeek} ครั้ง)`, note: `เหลืออีก ${workoutTargetPerWeek - workouts7d} ครั้งสัปดาห์นี้เพื่อล็อกระบบเผาผลาญ BMR` }
            : { status: 'at_risk', label: 'เสี่ยงเสียกล้ามเนื้อ (เวท 0 ครั้ง/7 วัน)', note: 'งานวิจัย BMJ 2025 ชี้ว่าเวท 2–3 ครั้ง/สัปดาห์ช่วยปกป้องกล้ามเนื้อและ BMR ช่วงลดน้ำหนักอย่างมีนัยสำคัญ' };

    return {
        hrMax,
        restingHr: rhr,
        zone2BpmRange: `${zone2Low}–${zone2High} bpm`,
        zone2Low,
        zone2High,
        talkTestCue: 'เดินเร็ว/ปั่นจนหายใจแรงขึ้นชัดเจน แต่ยังพูดเป็นประโยคยาว 6–8 คำได้โดยไม่หอบ (VT1 Threshold)',
        kcalPerStep,
        todayStepKcal,
        goalStepKcal,
        hiddenNeatLossKcalDay,
        hiddenNeatLossKcalWeek,
        muscleProtection,
    };
}

// ── 5. Next-12-Hour Predictive Behavioral Slip Forecast ──────────────────────
function computePredictiveRiskForecast({
    nowTs = Date.now(),
    forensics = {},
    weight = {},
    readiness = {},
    circadian = {},
    glp1 = {},
} = {}) {
    const hourNow = bkkHourFloat(nowTs);
    const sl = forensics.sleep || {};
    const mv = forensics.movement || {};
    const eaten = weight.eaten || {};
    const targets = weight.targets || {};

    const signals = [];

    // 1. Late-night craving & binge probability
    let cravingRisk = 22;
    if ((sl.ghrelinRiskPct || 0) >= 25) cravingRisk += 32;
    else if ((sl.ghrelinRiskPct || 0) >= 12) cravingRisk += 16;
    if ((eaten.protein || 0) < (targets.protein || 120) * 0.45 && hourNow >= 15) cravingRisk += 20;
    if ((weight.water || 0) < 1000 && hourNow >= 14) cravingRisk += 12;
    if (hourNow >= 19 || hourNow < 3) cravingRisk += 10;
    cravingRisk = clamp(Math.round(cravingRisk), 10, 95);
    signals.push({
        id: 'craving_surge',
        icon: '🌙',
        title: 'โอกาสหิวดึก / อยากของหวาน',
        window: '20:30–01:30 น.',
        probabilityPct: cravingRisk,
        severity: cravingRisk >= 68 ? 'high' : cravingRisk >= 45 ? 'medium' : 'low',
        driver: sl.ghrelinRiskPct >= 20
            ? `หนี้การนอน ${sl.sleepDebtHours7d} ชม. ดันฮอร์โมนหิว +${sl.ghrelinRiskPct}% และโปรตีนสะสมวันนี้ยังต่ำ`
            : 'เฝ้าระวังความหิวหลังมื้อเย็นและการเผลอกินของหวานหน้าจอ',
        armorAction: 'open_sos',
        armorLabel: 'เตรียมเกราะ Craving SOS',
    });

    // 2. Late sleep relapse probability
    let sleepSlipRisk = 20;
    if ((sl.lateNights7d || 0) >= 4) sleepSlipRisk += 48;
    else if ((sl.lateNights7d || 0) >= 2) sleepSlipRisk += 28;
    if (circadian.socialJetlagHours >= 2) sleepSlipRisk += 18;
    sleepSlipRisk = clamp(Math.round(sleepSlipRisk), 10, 95);
    signals.push({
        id: 'sleep_slip',
        icon: '🛌',
        title: 'โอกาสเผลอนอนดึกเกินเป้าคืนนี้',
        window: `${circadian.windows?.targetBedHm || '23:30'}–02:30 น.`,
        probabilityPct: sleepSlipRisk,
        severity: sleepSlipRisk >= 68 ? 'high' : sleepSlipRisk >= 45 ? 'medium' : 'low',
        driver: `7 คืนล่าสุดเข้านอนเฉลี่ย ${sl.avgBedtimeHm || 'ดึก'} น. (ช้ากว่าเป้า ${circadian.socialJetlagHours || 0} ชม.)`,
        armorAction: 'open_calls',
        armorLabel: 'ล็อกสายโทรเตือนนอน 23:30',
    });

    // 3. Logging / NEAT drop-off probability
    let neatRisk = 20;
    if (mv.stepTrendPct != null && mv.stepTrendPct <= -30) neatRisk += 35;
    if (hourNow >= 14 && (weight.meals || []).length === 0) neatRisk += 25;
    if ((mv.workouts7d || 0) === 0) neatRisk += 15;
    neatRisk = clamp(Math.round(neatRisk), 10, 95);
    signals.push({
        id: 'neat_slump',
        icon: '🚶',
        title: 'โอกาสก้าวเดิน/เวทหลุดเป้าวันนี้',
        window: '16:30–20:30 น.',
        probabilityPct: neatRisk,
        severity: neatRisk >= 65 ? 'high' : neatRisk >= 42 ? 'medium' : 'low',
        driver: `ก้าว 7 วันเฉลี่ย ${mv.recent7dAvgSteps || 0} ก้าว · เวทสัปดาห์นี้ ${mv.workouts7d || 0} ครั้ง`,
        armorAction: 'open_studio',
        armorLabel: 'เปิดสตูดิโอเวท 15 นาที',
    });

    signals.sort((a, b) => b.probabilityPct - a.probabilityPct);
    const top = signals[0];

    return {
        highestRisk: top,
        overallRiskPct: top.probabilityPct,
        signals,
        summary: `ความเสี่ยงสูงสุดใน 12 ชม. ข้างหน้า: ${top.title} (${top.probabilityPct}%) ช่วง ${top.window}`,
    };
}

// ── 6. Default Implementation Intentions ("If-Then" Plans, CBT-OB) ──────────
const DEFAULT_IF_THEN_PLANS = [
    {
        key: 'if_late_craving',
        category: 'craving',
        icon: '🌊',
        if_trigger: 'ถ้าหลัง 20:30 น. รู้สึกหิวหรืออยากของหวาน/โรตี/ชาเย็น',
        then_action: 'ฉันจะดื่มน้ำเย็น 1 แก้ว + เปิดโหมด Urge Surfing 3 นาทีก่อนตัดสินใจ (ถ้ายังหิวจริงกินเฉพาะไข่ต้ม 2 ฟอง)',
    },
    {
        key: 'if_southern_meal',
        category: 'nutrition',
        icon: '🍛',
        if_trigger: 'ถ้าต้องกินข้าวนอกบ้าน เช่น ข้าวหมกไก่ / ก๋วยเตี๋ยว / อาหารใต้',
        then_action: 'ฉันจะสั่ง "ข้าวครึ่งเดียว + เพิ่มเนื้อสัตว์ไม่ทอด + ผักสด" และกินผักกับเนื้อก่อนข้าวเสมอ',
    },
    {
        key: 'if_midnight_scroll',
        category: 'sleep',
        icon: '🌙',
        if_trigger: 'ถ้าถึงเวลา 23:15 น. และยังจับมือถืออยู่บนเตียง',
        then_action: 'ฉันจะวางมือถือชาร์จห่างจากเตียง เปิดโหมดห้ามรบกวน และหายใจ 4-7-8 สัก 3 รอบ',
    },
    {
        key: 'if_lapse_overeat',
        category: 'relapse',
        icon: '🛡️',
        if_trigger: 'ถ้าเผลอกินมื้อไหนเกินงบแคลอรีไปมาก',
        then_action: 'ฉันจะไม่โทษตัวเองและไม่กินพังต่อทั้งวัน แต่จะลุกเดินย่อย 15 นาทีทันที และกลับเข้าแผนปกติในมื้อถัดไป',
    },
];

// ── Global Evidence Knowledge Base (displayed transparently in UI) ──────────
const SCIENCE_PILLARS = [
    {
        id: 'hall_matador',
        badge: 'NIH / NIDDK & MATADOR',
        title: 'แบบจำลองพลังงานพลวัต & พักไดเอต',
        finding: 'ระบบเผาผลาญจะปรับลดลง ~50–130 kcal เมื่อน้ำหนักลด การพักกินเท่า TDEE 7 วันทุก 6–8 สัปดาห์ (MATADOR) ช่วยชะลอการตกของ BMR และป้องกันตบะแตก',
    },
    {
        id: 'chrononutrition',
        badge: 'Chrononutrition 2024–2025',
        title: 'นาฬิกาชีวภาพ & ฮอร์โมนหิว Ghrelin',
        finding: 'ความไวอินซูลินสูงสุดช่วงเช้า-บ่าย การนอนดึกหลังตี 1 ดันฮอร์โมนหิว Ghrelin สูงขึ้น 20–35% และปิดครัวก่อนนอน 3 ชม. ช่วยลดไขมันช่องท้องได้ดีกว่า',
    },
    {
        id: 'natural_glp1',
        badge: 'GLP-1 & Food Sequencing RCT',
        title: 'ปลุกฮอร์โมนอิ่ม GLP-1 ธรรมชาติ',
        finding: 'ดื่มน้ำ 500 มล. ก่อนกิน (Davy RCT) + กินผักและโปรตีนก่อนข้าว ลดกราฟน้ำตาลพุ่ง 20–35% และอาหาร UPF ทำให้กินเกินโดยไม่รู้ตัวถึง +508 kcal/วัน (Hall NIH RCT)',
    },
    {
        id: 'cbt_ob',
        badge: 'CBT-OB & Urge Surfing',
        title: 'จิตวิทยาแก้พฤติกรรม & กันหลุดยาว',
        finding: 'แผน "ถ้า...แล้ว..." (Implementation Intentions) และ Urge Surfing (รอคลื่นความอยากลดลงใน 10–15 นาที) พร้อมแยก "หลุดชั่วคราว (Lapse)" ออกจาก "ล้มเลิก (Relapse)"',
    },
    {
        id: 'knee_zone2',
        badge: 'BMJ 2025 & Biomechanics',
        title: 'เวทรักษากล้ามเนื้อ + ถนอมเข่า 4 เท่า',
        finding: 'เวท 2–3 ครั้ง/สัปดาห์รักษามวลกล้ามเนื้อช่วงลดไขมัน ลดน้ำหนักทุก 1 กก. ช่วยลดแรงกดข้อเข่าได้ ~4 กก./ก้าว และเดิน Zone 2 ด้วย Talk Test เผาไขมันได้ยั่งยืน',
    },
];

function buildScienceBundle({
    date = bkkDate(),
    nowTs = Date.now(),
    weight = {},
    forensics = {},
    readiness = {},
    habits = [],
    coachSettings = {},
} = {}) {
    const ws = weight.settings || {};
    const tgt = weight.targets || {};
    const prog = weight.progress || {};
    const actMap = { sedentary: 1.2, light: 1.375, moderate: 1.55, active: 1.725 };
    const activityFactor = actMap[ws.activity] || 1.375;

    const hallModel = computeHallDynamicModel({
        currentKg: prog.currentKg,
        startKg: prog.startKg,
        goalKg: prog.goalKg,
        heightCm: ws.heightCm,
        age: ws.age,
        sex: ws.sex,
        activityFactor,
        targetKcal: tgt.kcal,
        deficitKcal: tgt.deficit,
        bmr: tgt.bmr,
        tdee: tgt.tdee,
        startDate: ws.startDate,
        date,
        weights: weight.weights || [],
        stepGoal: weight.stepGoal || 7500,
    });

    const circadian = computeChrononutritionProfile({
        nowTs,
        sleep: forensics.sleep || {},
        coachSettings,
        weightSettings: ws,
        mealsToday: weight.meals || [],
        fastingToday: !!weight.fastingToday,
    });

    const glp1 = computeGlp1SatietyEngine({
        eaten: weight.eaten || {},
        targets: tgt,
        mealsToday: weight.meals || [],
        waterMl: weight.water || 0,
        habits,
        steps: weight.steps || 0,
        stepGoal: weight.stepGoal || 7500,
        nowTs,
    });

    const latestBody = (weight.weightLogs || []).find((x) => x.body)?.body || null;
    const rhr = latestBody?.heartRate || forensics.sensors?.hrHistoricalAvg || null;
    const zone2Neat = computeZone2AndNeat({
        age: ws.age,
        restingHr: rhr && rhr < 95 ? rhr : null,
        weightKg: prog.currentKg,
        recent7dAvgSteps: forensics.movement?.recent7dAvgSteps || 0,
        prior7dAvgSteps: forensics.movement?.prior7dAvgSteps || 0,
        todaySteps: weight.steps || 0,
        stepGoal: weight.stepGoal || 7500,
        workouts7d: forensics.movement?.workouts7d || 0,
        workoutTargetPerWeek: Array.isArray(ws.workoutDays) ? ws.workoutDays.length : 3,
    });

    const riskForecast = computePredictiveRiskForecast({
        nowTs,
        forensics,
        weight,
        readiness,
        circadian,
        glp1,
    });

    return {
        version: '3.0',
        hallModel,
        circadian,
        glp1,
        zone2Neat,
        riskForecast,
        pillars: SCIENCE_PILLARS,
    };
}

module.exports = {
    buildScienceBundle,
    computeHallDynamicModel,
    computeChrononutritionProfile,
    computeGlp1SatietyEngine,
    computeZone2AndNeat,
    computePredictiveRiskForecast,
    classifyMealQuality,
    DEFAULT_IF_THEN_PLANS,
    SCIENCE_PILLARS,
};
