/**
 * antiCheat.js — جلوگیری از تقلب (سطح حرفه‌ای پایه)
 *
 * سمت سرور:
 * - محدودیت زمانی هر سوال (حداقل/حداکثر زمان پاسخ)
 * - ثبت رویدادهای تقلب (tab-switch, copy, right-click, visibility)
 * - محدودیت تعداد رویداد و امتیاز پرچم (flag)
 * - حداکثر مدت مجاز جلسه
 */
'use strict';

const { query } = require('../db/pool');

/** حداکثر مدت جلسه آزمون (میلی‌ثانیه) — به‌ازای هر سوال حدود ۹۰ ثانیه + ۱۵ دقیقه اضافه */
const MAX_SESSION_MS = 90 * 60 * 1000; // ۹۰ دقیقه

/** حداقل زمان پاسخ به هر سوال (ثانیه) — زودتر از این یعنی پاسخ تصادفی/خوانده‌نشده */
const MIN_ANSWER_SECONDS = 3;

/** حداکثر زمان پاسخ به هر سوال (ثانیه) — برای جلوگیری از مکث طولانی/خواندن بیرونی */
const MAX_ANSWER_SECONDS = 180;

/** حداکثر رویداد تقلب مجاز قبل از اخطار جدی */
const FLAG_LIMIT = 5;

/** انواع رویداد تقلب قابل ثبت */
const EVENT_TYPES = ['tab_switch', 'copy', 'paste', 'right_click', 'blur', 'devtools', 'timeout_low', 'timeout_high'];

/**
 * اعتبارسنجی زمان پاسخ سرور-سمت
 * @returns {null|string} پیام خطا یا null
 */
function validateTiming(seconds) {
  if (typeof seconds !== 'number' || !isFinite(seconds) || seconds < 0) return 'زمان پاسخ نامعتبر است.';
  if (seconds < MIN_ANSWER_SECONDS) return 'پاسخ بسیار سریع ثبت شد؛ لطفاً سوال را با دقت بخوانید.';
  if (seconds > MAX_ANSWER_SECONDS) return 'زمان پاسخ بیش از حد مجاز بود.';
  return null;
}

/**
 * ثبت رویداد تقلب و به‌روزرسانی شمارنده پرچم جلسه
 * @returns {Promise<number>} تعداد کل پرچم‌های جلسه
 */
async function logEvent(sessionId, type, meta) {
  if (!EVENT_TYPES.includes(type)) return 0;
  try {
    await query(
      `INSERT INTO session_events (session_id, type, payload, created_at)
       VALUES (?, ?, ?, NOW())`,
      [sessionId, type, JSON.stringify(meta || {})]
    );
    const cnt = await query(
      `SELECT COUNT(*) AS c FROM session_events WHERE session_id = ? AND type IN (${EVENT_TYPES.map(() => '?').join(',')})`,
      [sessionId, ...EVENT_TYPES]
    );
    const flagCount = Number(cnt[0].c);
    await query(`UPDATE exam_sessions SET flag_count = ? WHERE id = ?`, [flagCount, sessionId]);
    return flagCount;
  } catch (e) {
    console.error('logEvent error:', e.message);
    return 0;
  }
}

/** بررسی انقضای مدت جلسه */
function isSessionExpired(startedAt) {
  if (!startedAt) return false;
  const t = new Date(startedAt).getTime();
  if (!t) return false;
  return Date.now() - t > MAX_SESSION_MS;
}

module.exports = {
  MAX_SESSION_MS,
  MIN_ANSWER_SECONDS,
  MAX_ANSWER_SECONDS,
  FLAG_LIMIT,
  EVENT_TYPES,
  validateTiming,
  logEvent,
  isSessionExpired,
};
