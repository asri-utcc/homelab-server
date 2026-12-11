'use strict';
const fs = require('fs');
const path = require('path');
const { getDb, getAllSettings, genId, DATA_DIR } = require('./db');

const MOMENTS_DIR = path.join(DATA_DIR, 'moments');
fs.mkdirSync(MOMENTS_DIR, { recursive: true });

function saveMoment({
  studentId, familyId, bookingId = null, teacherId = null,
  tag = 'special', caption = '', buffer, mimeType = 'video/webm', durationSec = 18
}, conn = getDb()) {
  const settings = getAllSettings(conn);
  const retentionDays = Math.max(7, Number(settings.momentsRetentionDays) || 30);
  const id = genId('mom_');
  const ext = mimeType.includes('mp4') ? 'mp4' : 'webm';
  const filename = `${id}.${ext}`;
  const fullPath = path.join(MOMENTS_DIR, filename);

  fs.mkdirSync(MOMENTS_DIR, { recursive: true });
  fs.writeFileSync(fullPath, buffer);

  const now = new Date();
  const expires = new Date(now.getTime() + retentionDays * 86400000);
  conn.prepare(`
    INSERT INTO moments (id, student_id, family_id, booking_id, teacher_id, tag, caption, file_path, mime_type, duration_sec, size_bytes, created_at, expires_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id, studentId, familyId, bookingId, teacherId,
    String(tag || 'special').slice(0, 32),
    String(caption || 'Special classroom moment!').slice(0, 240),
    filename, mimeType, Number(durationSec) || 15, buffer.length,
    now.toISOString(), expires.toISOString()
  );

  return conn.prepare('SELECT * FROM moments WHERE id = ?').get(id);
}

function listMoments({ familyId = null, studentId = null, limit = 50 } = {}, conn = getDb()) {
  if (studentId) {
    return conn.prepare(`
      SELECT m.*, s.nickname AS student_nickname, s.avatar_emoji
      FROM moments m JOIN students s ON s.id = m.student_id
      WHERE m.student_id = ? ORDER BY m.created_at DESC LIMIT ?
    `).all(studentId, limit);
  }
  if (familyId) {
    return conn.prepare(`
      SELECT m.*, s.nickname AS student_nickname, s.avatar_emoji
      FROM moments m JOIN students s ON s.id = m.student_id
      WHERE m.family_id = ? ORDER BY m.created_at DESC LIMIT ?
    `).all(familyId, limit);
  }
  return conn.prepare(`
    SELECT m.*, s.nickname AS student_nickname, s.avatar_emoji
    FROM moments m JOIN students s ON s.id = m.student_id
    ORDER BY m.created_at DESC LIMIT ?
  `).all(limit);
}

function getMomentFile(momentId, conn = getDb()) {
  const row = conn.prepare('SELECT * FROM moments WHERE id = ?').get(momentId);
  if (!row) return null;
  const fullPath = path.join(MOMENTS_DIR, path.basename(row.file_path));
  if (!fs.existsSync(fullPath)) return null;
  return { row, fullPath };
}

function deleteMoment(momentId, conn = getDb()) {
  const row = conn.prepare('SELECT * FROM moments WHERE id = ?').get(momentId);
  if (!row) return false;
  const fullPath = path.join(MOMENTS_DIR, path.basename(row.file_path));
  try { fs.unlinkSync(fullPath); } catch (_) { /* ignore */ }
  conn.prepare('DELETE FROM moments WHERE id = ?').run(momentId);
  return true;
}

function cleanupExpiredMoments(conn = getDb()) {
  const nowIso = new Date().toISOString();
  const expired = conn.prepare('SELECT id, file_path FROM moments WHERE expires_at < ?').all(nowIso);
  for (const m of expired) {
    try { fs.unlinkSync(path.join(MOMENTS_DIR, path.basename(m.file_path))); } catch (_) { /* ignore */ }
    conn.prepare('DELETE FROM moments WHERE id = ?').run(m.id);
  }
  return expired.length;
}

module.exports = {
  MOMENTS_DIR,
  saveMoment,
  listMoments,
  getMomentFile,
  deleteMoment,
  cleanupExpiredMoments
};
