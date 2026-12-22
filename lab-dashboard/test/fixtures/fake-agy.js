#!/usr/bin/env node
'use strict';
// agy ปลอมสำหรับเทส: รับ stream-json ทีละบรรทัด ตอบ event result
const rl = require('node:readline').createInterface({ input: process.stdin });
rl.on('line', (line) => {
    let text = '';
    try { text = JSON.parse(line).message.content[0].text; } catch (_) { return; }
    let response = 'สวัสดีขอรับ นายท่าน';
    if (text.includes('ตอบคำเดียวว่า พร้อม')) response = 'พร้อม';
    else if (text.includes('ขอเครื่องมือ')) response = '@@TOOL';
    else if (text.includes('[ข้อมูลจากระบบ')) response = 'ยืนยันตามข้อมูลจากระบบขอรับ';
    const delay = text.includes('ช้ามาก') ? 60000 : 20;
    setTimeout(() => {
        process.stdout.write(JSON.stringify({ event: 'result', result: { status: 'SUCCESS', response, usage: { total_tokens: 100 } } }) + '\n');
    }, delay);
});
