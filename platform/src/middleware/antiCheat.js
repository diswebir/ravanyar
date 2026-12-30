/**
 * antiCheat.js — ضدتقلب سطح حرفه‌ای پایه (سمت سرور)
 *  - ثبت رویدادهای تقلب و شمارش پرچم‌ها (flag_count)
 *  - زمان‌سنجی پاسخ: پاسخ‌های خیلی سریع/خیلی کند «پرچم» می‌خورند ولی رد نمی‌شوند
 *    (بیمار گیر نمی‌کند؛ گزارش نشان می‌دهد)
 *  - سقف مدت جلسه
 */
'use strict';

const { query } = require('../db/pool');

const MAX_SESSION_MS = 90 * 60 * 1000; // ۹۰ دقیقه
const MIN_ANSWER_SECONDS = 2;
const MAX_ANSWER_SECONDS = 180;
const FLAG_LIMIT = 5;
const FLAG_TYPES = ['tab_switch', 'copy', 'paste', 'right_click', 'blur', 'devtools', 'timeout_low', 'timeout_high'];

/** طبقه‌بندی زمان پاسخ: null یعنی طبیعی */
function classifyTiming(seconds) {
  if (typeof seconds !== 'number' || !isFinite(seconds) || seconds < 0) return 'timeout_low';
  if (seconds < MIN_ANSWER_SECONDS) return 'timeout_low';
  if (seconds > MAX_ANSWER_SECONDS) return 'timeout_high';
  return null;
}

/** ثبت رویداد و به‌روزرسانی flag_count؛ برمی‌گرداند تعداد پرچم‌ها */
async function logEvent(sessionId, type, meta) {
  if (!FLAG_TYPES.includes(type)) return 0;
  try {
    await query(
      `INSERT INTO session_events (session_id, type, payload, created_at) VALUES (?, ?, ?, NOW())`,
      [sessionId, type, JSON.stringify(meta || {}).slice(0, 500)]
    );
    const [row] = await query(
      `SELECT COUNT(*) AS c FROM session_events WHERE session_id = ? AND type IN (${FLAG_TYPES.map(() => '?').join(',')})`,
      [sessionId, ...FLAG_TYPES]
    );
    const flags = Number(row.c);
    await query(`UPDATE exam_sessions SET flag_count = ? WHERE id = ?`, [flags, sessionId]);
    return flags;
  } catch (e) {
    console.error('logEvent:', e.message);
    return 0;
  }
}

/** انقضا بر اساس ثانیه‌های سپری‌شده که خود MySQL حساب کرده (بدون اختلاف منطقه زمانی) */
function isExpiredSeconds(elapsedSeconds) {
  const n = Number(elapsedSeconds);
  return Number.isFinite(n) && n * 1000 > MAX_SESSION_MS;
}

function isSessionExpired(startedAt) {
  if (!startedAt) return false;
  const t = new Date(startedAt).getTime();
  return !!t && Date.now() - t > MAX_SESSION_MS;
}

module.exports = {
  MAX_SESSION_MS,
  MIN_ANSWER_SECONDS,
  MAX_ANSWER_SECONDS,
  FLAG_LIMIT,
  FLAG_TYPES,
  classifyTiming,
  logEvent,
  isSessionExpired,
  isExpiredSeconds,
};
