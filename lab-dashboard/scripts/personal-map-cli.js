#!/usr/bin/env node
'use strict';

/**
 * personal-map — CLI ของแผนที่ส่วนตัว (Personal Map OS) สำหรับ AI chat / terminal
 *
 * เรียกผ่าน API ของ lab-dashboard (http://172.17.0.1:8090/api/map/*) เพื่อให้ใช้
 * state เดียวกับระบบเตือน/ระบบโทร; ถ้า dashboard ไม่ตอบ จะ fallback อ่านฐานข้อมูลตรง
 * (เฉพาะคำสั่งที่ไม่ต้องโทร/แจ้งเตือน)
 */

const BASE = (process.env.LAB_DASHBOARD_URL || 'http://172.17.0.1:8090').replace(/\/+$/, '');

const USAGE = `personal-map — แผนที่ส่วนตัวของนายท่าน

  personal-map live                              ตำแหน่ง/ความเร็ว/โหมดขับรถ + กล้อง/ด่านข้างหน้า
  personal-map ahead                             กล้อง/ด่านข้างหน้าในระยะเตือน
  personal-map route <ปลายทาง> [--from X] [--round]
                                                 สแกนกล้อง/ด่านตลอดเส้นทางถนนจริง (ขาไป/ขากลับ)
  personal-map depart <ปลายทาง> --arrive HH:MM [--from X] [--buffer N] [--stop N] [--remind]
                                                 ต้องออกกี่โมงถึงจะถึงทัน (+ตั้งโทรเตือน)
  personal-map add <speed_camera|red_light_camera|checkpoint|police_check|hazard> [--name X] [--notes X] [--max N] [--severity 1-3]
                                                 ปักกล้อง/ด่าน ณ ตำแหน่งปัจจุบัน
  personal-map place <ชื่อ> [--category home|family|shop|work|mosque|cafe|hospital|parking|airport|other] [--notes X]
                                                 บันทึกตำแหน่งปัจจุบันเป็นสถานที่
  personal-map near <สถานที่> [--radius กม.]      กล้อง/ด่านรอบเมือง/สถานที่
  personal-map trips [--days N]                  ทริปย้อนหลัง
  personal-map analytics [--days N]              สถิติการเดินทาง + ค่าน้ำมัน + คะแนนขับ
  personal-map diagnostics                       ตรวจสุขภาพระบบจับตำแหน่ง & Geofence (หมุดซ้ำ/แอป)
  personal-map ask "<คำถาม>"                     ถาม AI Map Copilot (เส้นทาง/ทริป/จุดเสี่ยง/สั่งเปิด-ปิดด่าน)
  personal-map checkpoint <on|off|snooze> [นาที] เปิด/ปิด/พักเสียงแจ้งเตือนด่านตรวจทันที (เช่น snooze 60)
  personal-map alerts [--limit N]                ประวัติการเตือน
  personal-map osm-import [--scope th|south]     นำเข้ากล้อง/ด่านจาก OpenStreetMap
  personal-map share [ชั่วโมง] [--label X] [--trail นาที] [--no-speed]
                                                 สร้างลิงก์แชร์ตำแหน่งสดแบบหมดอายุเอง (ค่าเริ่มต้น 2 ชม.)
  personal-map shares                            ลิงก์แชร์ที่ยังใช้งานอยู่
  personal-map unshare [token|all]               ยกเลิกลิงก์แชร์

  เพิ่ม --json เพื่อดูผลดิบ  ·  หน้าเว็บ: https://homelab.tail285279.ts.net/map`;

function parseArgs(argv) {
    const pos = [];
    const opt = {};
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i];
        if (a.startsWith('--')) {
            const k = a.slice(2);
            const next = argv[i + 1];
            if (next === undefined || next.startsWith('--')) opt[k] = true;
            else { opt[k] = next; i++; }
        } else pos.push(a);
    }
    return { pos, opt };
}

async function http(path, body) {
    const init = { method: body === undefined ? 'GET' : 'POST', headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(130000) };
    if (body !== undefined) { init.headers['Content-Type'] = 'application/json'; init.body = JSON.stringify(body); }
    const r = await fetch(BASE + path, init);
    if (r.status === 404 && /^\/api\/map\//.test(path)) {
        const txt = await r.text();
        if (!txt.includes('"ok"')) throw Object.assign(new Error('dashboard ยังไม่รองรับ /api/map'), { offline: true });
        return JSON.parse(txt);
    }
    return r.json();
}

async function direct(action, args) {
    const map = require('../personal-map-manager');
    const mgr = map.createPersonalMapManager({});
    if (action === 'live') return mgr.liveSnapshot();
    if (action === 'diagnostics') return mgr.getDiagnostics();
    if (action === 'analytics') return { ok: true, ...map.tripAnalytics({ days: args.days || 30 }) };
    if (action === 'ask') return mgr.aiCopilot.ask({ message: args.message || '' });
    if (action === 'alerts') return { ok: true, alerts: mgr.listAlerts({ limit: args.limit }) };
    if (action === 'osm-import') return map.importOsmHazards({ scope: args.scope || 'th' });
    return mgr.tool(args);
}

async function call(action, args, { path, body } = {}) {
    try {
        return await http(path || '/api/map/tool', body !== undefined ? body : args);
    } catch (err) {
        if (args.remind) throw new Error(`ติดต่อ dashboard ไม่ได้ (${err.message}) — ตั้งโทรเตือนไม่ได้`);
        return direct(action, args);
    }
}

function km(m) { return m < 1000 ? `${Math.round(m)} ม.` : `${(m / 1000).toFixed(1)} กม.`; }

function printOut(cmd, r) {
    if (!r || r.ok === false) {
        console.error(`❌ ${(r && r.error) || 'ไม่สำเร็จ'}`);
        process.exitCode = 1;
        return;
    }
    switch (cmd) {
        case 'live': {
            if (!r.fix) { console.log('ยังไม่มีพิกัดจากมือถือ'); return; }
            const m = r.motion || {};
            console.log(`📍 ${r.fix.label} (${r.fix.lat.toFixed(5)}, ${r.fix.lng.toFixed(5)}) · อัปเดต ${r.fix.ageSec} วิที่แล้ว`);
            console.log(`🚗 ความเร็ว ${m.speedKmh != null ? Math.round(m.speedKmh) : '—'} กม./ชม. · ทิศ${m.direction_th || ' —'} · โหมดขับรถ ${r.driving && r.driving.active ? 'เปิด' : 'ปิด'}`);
            for (const h of r.ahead || []) console.log(`  ${h.icon} ${h.name || h.category_th} อีก ${km(h.distance_m)}${h.maxspeed_kmh ? ` (จำกัด ${h.maxspeed_kmh})` : ''}`);
            if (!(r.ahead || []).length) console.log('  ข้างหน้าไม่มีกล้อง/ด่านในระยะเตือน');
            return;
        }
        case 'ahead': console.log(r.summary_th); return;
        case 'route':
            for (const l of r.legs) {
                console.log(`🧭 ${l.name}: ${l.from} → ${l.to} · ${l.distance_km} กม. · ~${l.duration_min} นาที`);
                if (!l.hazards.length) console.log('   ไม่พบกล้อง/ด่านบนเส้นทาง');
                for (const h of l.hazards) console.log(`   กม. ${h.km} · ${h.name || h.category}${h.maxspeed_kmh ? ` (จำกัด ${h.maxspeed_kmh})` : ''}${h.strict ? ' ⚠️เข้มงวด' : ''} · ~${h.eta_min} นาทีจากต้นทาง`);
            }
            return;
        case 'depart':
            console.log(`🕐 ${r.message_th}`);
            console.log(`   OSRM ${r.breakdown.osrmMin} นาที × pace ${r.breakdown.paceFactor} (${r.breakdown.paceSource}) × จราจร ${r.breakdown.trafficFactor} · กล้อง/ด่านบนทาง ${r.hazards_on_route} จุด`);
            if (r.reminder) console.log(r.reminder.ok ? `📞 ตั้งโทรเตือนแล้ว ${r.reminder.confirmedThaiTime || ''}` : `⚠️ ตั้งโทรเตือนไม่ได้: ${r.reminder.error}`);
            return;
        case 'add': case 'place': console.log(`✅ ${r.message}`); return;
        case 'near':
            console.log(`📍 รอบ${r.near}:`);
            for (const p of r.pins) console.log(`   ${p.km} กม. · ${p.name || p.category}${p.maxspeed_kmh ? ` (จำกัด ${p.maxspeed_kmh})` : ''}${p.strict ? ' ⚠️เข้มงวด' : ''}`);
            if (!r.pins.length) console.log('   ไม่พบจุดในรัศมี');
            return;
        case 'trips':
            for (const t of r.trips) console.log(`${t.date} ${t.start}-${t.end} · ${t.from} → ${t.to} · ${t.km} กม. ${t.min} นาที · สูงสุด ${Math.round(t.max_kmh || 0)} กม./ชม.`);
            if (!r.trips.length) console.log('ยังไม่มีทริปในช่วงนี้');
            return;
        case 'checkpoint': console.log(`✅ ${r.message || JSON.stringify(r.alertStatus)}`); return;
        case 'alerts':
            for (const a of r.alerts) console.log(`${a.date} ${a.hhmm} [${a.kind}/${a.action}] ${a.message}`);
            if (!r.alerts.length) console.log('ยังไม่มีการเตือน');
            return;
        case 'diagnostics':
            console.log(`🩺 Personal Map Diagnostics (App v${(r.telemetry && r.telemetry.appVersion) || '?'} · Persona: ${(r.activePersona && r.activePersona.name) || '-'})`);
            for (const c of r.checks || []) console.log(`  ${c.status === 'ok' ? '✅' : c.status === 'warn' ? '⚠️' : 'ℹ️'} ${c.title} — ${c.detail}`);
            return;
        case 'analytics':
            console.log(`📊 สถิติ ${r.days} วัน: ${r.tripsCount} ทริป · ${r.totalKm} กม. · ~฿${r.estFuelThb} ค่าน้ำมัน · สูงสุด ${r.maxSpeedKmh} กม./ชม. · คะแนน ${r.drivingScore}/100`);
            return;
        case 'ask':
            console.log(`${(r.persona && r.persona.emoji) || '🤖'} ${(r.persona && r.persona.name) || 'AI'} (${r.source || ''}):\n${r.reply}`);
            return;
        case 'share':
            console.log(r.ok ? `🔗 ${r.url}\n   หมดอายุ ${r.expires_th} น.${r.public_ready ? '' : '\n   ⚠️ เปิด Tailscale Funnel ไม่สำเร็จ — คนนอก tailnet ยังเปิดไม่ได้'}` : `❌ ${r.error}`);
            return;
        case 'shares':
            if (!r.links || !r.links.length) { console.log('ไม่มีลิงก์แชร์ที่ใช้งานอยู่'); return; }
            for (const l of r.links) console.log(`🔗 ${l.label || '(ไม่มีชื่อ)'} · ถึง ${l.expires_th} · เปิดดู ${l.views} ครั้ง\n   ${l.url}\n   token: ${l.token}`);
            return;
        case 'unshare': console.log(r.message || JSON.stringify(r)); return;
        case 'osm-import':
            console.log(`✅ OSM ${r.scopeLabel}: ${r.fetched} จุด (ใหม่ ${r.added}, อัปเดต ${r.updated}, ลบ ${r.removed}, คงค่าที่นายท่านแก้ ${r.keptUserEdits})`);
            return;
        default: console.log(JSON.stringify(r, null, 2));
    }
}

async function main() {
    const { pos, opt } = parseArgs(process.argv.slice(2));
    const cmd = pos[0];
    if (!cmd || cmd === 'help' || opt.help) { console.log(USAGE); return; }
    let r;
    switch (cmd) {
        case 'live': r = await call('live', {}, { path: '/api/map/live' }); break;
        case 'ahead': r = await call('tool', { action: 'hazards_ahead' }); break;
        case 'route':
            r = await call('tool', { action: 'route_hazards', to: pos.slice(1).join(' '), from: opt.from, round_trip: !!opt.round });
            break;
        case 'depart':
            r = await call('tool', { action: 'plan_departure', to: pos.slice(1).join(' '), from: opt.from, arrive_by: opt.arrive, buffer_min: opt.buffer != null ? Number(opt.buffer) : undefined, stop_min: opt.stop != null ? Number(opt.stop) : undefined, remind: !!opt.remind });
            break;
        case 'add':
            r = await call('tool', { action: 'add_hazard_here', category: pos[1] || 'speed_camera', name: opt.name || '', notes: opt.notes || '', maxspeed_kmh: opt.max != null ? Number(opt.max) : null, severity: opt.severity != null ? Number(opt.severity) : 2 });
            break;
        case 'place':
            r = await call('tool', { action: 'save_place_here', name: pos.slice(1).join(' '), category: opt.category || 'other', notes: opt.notes || '' });
            break;
        case 'near': r = await call('tool', { action: 'nearby_pins', near: pos.slice(1).join(' ') || 'current', radius_km: opt.radius != null ? Number(opt.radius) : 15 }); break;
        case 'trips': r = await call('tool', { action: 'recent_trips', days: opt.days != null ? Number(opt.days) : 7 }); break;
        case 'analytics': r = await call('analytics', { days: opt.days != null ? Number(opt.days) : 30 }, { path: `/api/map/trips/analytics?days=${Number(opt.days) || 30}` }); break;
        case 'diagnostics': r = await call('diagnostics', {}, { path: '/api/map/diagnostics' }); break;
        case 'ask': r = await call('ask', { message: pos.slice(1).join(' ') }, { path: '/api/map/ai/ask', body: { message: pos.slice(1).join(' ') } }); break;
        case 'checkpoint': {
            const mode = String(pos[1] || '').toLowerCase();
            if (mode === 'off' || mode === '0' || mode === 'mute') {
                r = await call('tool', { action: 'set_alerts', target: 'checkpoint', enabled: false });
            } else if (mode === 'on' || mode === '1' || mode === 'unmute') {
                r = await call('tool', { action: 'set_alerts', target: 'checkpoint', enabled: true });
            } else if (mode === 'snooze' || mode === 'pause') {
                const mins = Number(pos[2] || opt.min || 60);
                r = await call('tool', { action: 'set_alerts', target: 'checkpoint', snooze_min: mins });
            } else {
                r = await call('live', {}, { path: '/api/map/state' });
                if (r && r.alertStatus) {
                    const st = r.alertStatus;
                    r = { ok: true, alertStatus: st, message: `เตือนด่านตรวจ: ${st.checkpointActive ? 'เปิด' : st.checkpointSnoozed ? `พักถึง ${st.checkpointSnoozeUntilHHMM} น.` : 'ปิด'} · เตือนกล้อง: ${st.cameraActive ? 'เปิด' : 'ปิด'}` };
                }
            }
            break;
        }
        case 'alerts': r = await call('alerts', { limit: opt.limit || 20 }, { path: `/api/map/alerts?limit=${Number(opt.limit) || 20}` }); break;
        case 'osm-import': r = await call('osm-import', { scope: opt.scope || 'th' }, { path: '/api/map/osm-import', body: { scope: opt.scope || 'th' } }); break;
        case 'share':
            r = await call('tool', { action: 'share_location', hours: pos[1] != null ? Number(pos[1]) : 2, label: opt.label || '', trail_min: opt.trail != null ? Number(opt.trail) : 30, show_speed: !opt['no-speed'] });
            break;
        case 'shares': r = await call('tool', { action: 'list_shares' }); break;
        case 'unshare': r = await call('tool', { action: 'revoke_share', token: pos[1] || 'all' }); break;
        default:
            console.error(`ไม่รู้จักคำสั่ง "${cmd}"\n\n${USAGE}`);
            process.exitCode = 2;
            return;
    }
    if (opt.json) console.log(JSON.stringify(r, null, 2));
    else printOut(cmd, r);
}

main().catch((err) => { console.error(`❌ ${err.message}`); process.exitCode = 1; }).finally(() => setTimeout(() => process.exit(process.exitCode || 0), 50));
