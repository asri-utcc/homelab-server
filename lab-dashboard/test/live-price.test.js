// ราคาสด: family.cost ต้องตามราคาตลาดที่ researcher วัดได้ (เช่น Carbon $2/$10 → $4/$20) แทนค่าฝัง
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'liveprice-'));
process.env.MODEL_REGISTRY_FILE = path.join(tmp, 'reg.json');
const now = new Date().toISOString();
const old = new Date(Date.now() - 30 * 24 * 3600 * 1000).toISOString();
const entry = (id, family, pricing, researchedAt = now, meets = true) => ({
    id, name: id, engine: 'agy', family, status: 'active', source: 'builtin', confidence: 98,
    suggested: { q: { code: 90, analysis: 90, chat: 90 }, cost: 1 },
    research: { meetsMinSources: meets, pricing, researchedAt }
});
const ext = (i, o, c) => ({ inputUsdPer1M: i, outputUsdPer1M: o, costSource: 'external', baseCost: c });
fs.writeFileSync(process.env.MODEL_REGISTRY_FILE, JSON.stringify({
    version: 1, models: {
        'x-carbon-low': entry('x-carbon-low', 'x-carbon', ext(4, 20, 2.667)),
        'x-carbon-high': entry('x-carbon-high', 'x-carbon', ext(4, 20, 2.667)),
        'x-old-low': entry('x-old-low', 'x-old', ext(9, 45, 6), old),
        'x-weak-low': entry('x-weak-low', 'x-weak', ext(9, 45, 6), now, false)
    }, customFamilies: []
}));

const reg = require('../model-registry');
const fams = reg.getEffectiveFamilies([
    { id: 'x-carbon', prefix: 'x-carbon-', variants: ['low', 'high'], cost: 1.5 },
    { id: 'x-old', prefix: 'x-old-', variants: ['low'], cost: 2 },
    { id: 'x-weak', prefix: 'x-weak-', variants: ['low'], cost: 2 }
]);
const by = Object.fromEntries(fams.map((f) => [f.id, f]));
assert.strictEqual(by['x-carbon'].cost, 2.667, 'ใช้ราคาตลาดสดแทนค่าฝัง');
assert.strictEqual(by['x-carbon'].staticCost, 1.5);
assert.strictEqual(by['x-old'].cost, 2, 'ราคาเก่าเกิน 14 วัน → ใช้ค่าฝัง');
assert.strictEqual(by['x-weak'].cost, 2, 'แหล่งไม่พอ → ใช้ค่าฝัง');

process.env.MODEL_LIVE_PRICE = 'off';
const off = reg.getEffectiveFamilies([{ id: 'x-carbon', prefix: 'x-carbon-', variants: ['low'], cost: 1.5 }]);
assert.strictEqual(off[0].cost, 1.5, 'ปิดได้ด้วย MODEL_LIVE_PRICE=off');
console.log('live-price: all passed');
