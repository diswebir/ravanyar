'use strict';
/**
 * اجرای آزمون: نگهداری وضعیت، ثبت پاسخ و تعیین سؤال بعدی.
 * هر تغییر وضعیت داخل تراکنش و با قفل ردیف آزمون انجام می‌شود.
 */
const db = require('../db');
const engine = require('../assessment/engine');
const { DomainError } = require('./accounts');

const ATTEMPT_TTL_MS = 3 * 60 * 60 * 1000; // هر آزمون حداکثر ۳ ساعت فعال می‌ماند
const MAX_EVENTS = 500;
const ALLOWED_EVENTS = new Set(['blur', 'hidden', 'copy', 'cut', 'paste', 'contextmenu', 'devtools', 'print']);

function isExpired(attempt, now = new Date()) {
  return now.getTime() - new Date(attempt.started_at).getTime() > ATTEMPT_TTL_MS;
}

async function loadAnswers(tx, attemptId) {
  const rows = await tx.query(
    'SELECT item_id AS itemId, value, latency_ms AS latencyMs FROM answers WHERE attempt_id = ? ORDER BY id',
    [attemptId],
  );
  return rows.map((r) => ({ itemId: Number(r.itemId), value: Number(r.value), latencyMs: r.latencyMs === null ? null : Number(r.latencyMs) }));
}

/** سؤال بعدی را (در صورت نیاز) تعیین و ذخیره می‌کند و وضعیت فعلی را برمی‌گرداند */
async function currentStep(attemptId) {
  return db.withTransaction(async (tx) => {
    const attempt = await tx.one('SELECT * FROM attempts WHERE id = ? FOR UPDATE', [attemptId]);
    if (!attempt) throw new DomainError('آزمون پیدا نشد.', 404);
    const now = new Date();
    if (attempt.status === 'completed') return { state: 'completed', attempt };
    if (attempt.status === 'expired') return { state: 'expired', attempt };
    if (isExpired(attempt, now)) {
      await tx.query("UPDATE attempts SET status = 'expired', current_item = NULL WHERE id = ?", [attemptId]);
      return { state: 'expired', attempt };
    }
    if (attempt.current_item) {
      return {
        state: 'question',
        attempt,
        itemId: attempt.current_item,
        kind: attempt.current_kind,
        index: (await loadAnswers(tx, attemptId)).length + 1,
      };
    }
    const answers = await loadAnswers(tx, attemptId);
    const step = engine.nextStep({ seed: attempt.seed, answers });
    if (!step) {
      await tx.query(
        "UPDATE attempts SET status = 'completed', finished_at = ?, last_activity_at = ? WHERE id = ?",
        [now, now, attemptId],
      );
      return { state: 'completed', attempt };
    }
    await tx.query(
      'UPDATE attempts SET current_item = ?, current_kind = ?, current_shown_at = ?, last_activity_at = ? WHERE id = ?',
      [step.itemId, step.kind, now, now, attemptId],
    );
    return { state: 'question', attempt, itemId: step.itemId, kind: step.kind, index: answers.length + 1 };
  });
}

/**
 * ثبت پاسخ. فقط برای سؤال فعلی پذیرفته می‌شود (جلوگیری از ارسال دوباره یا جابه‌جایی).
 */
async function submitAnswer(attemptId, itemId, value) {
  return db.withTransaction(async (tx) => {
    const attempt = await tx.one('SELECT * FROM attempts WHERE id = ? FOR UPDATE', [attemptId]);
    if (!attempt) throw new DomainError('آزمون پیدا نشد.', 404);
    if (attempt.status !== 'in_progress') throw new DomainError('این آزمون دیگر فعال نیست.', 409);
    const now = new Date();
    if (isExpired(attempt, now)) {
      await tx.query("UPDATE attempts SET status = 'expired', current_item = NULL WHERE id = ?", [attemptId]);
      throw new DomainError('زمان این آزمون به پایان رسیده است.', 410);
    }
    if (Number(attempt.current_item) !== Number(itemId)) {
      throw new DomainError('این سؤال دیگر فعال نیست. صفحه را تازه‌سازی کنید.', 409);
    }
    const latency = attempt.current_shown_at ? now.getTime() - new Date(attempt.current_shown_at).getTime() : null;
    await tx.query(
      'INSERT INTO answers (center_id, attempt_id, item_id, value, latency_ms, answered_at) VALUES (?, ?, ?, ?, ?, ?)',
      [attempt.center_id, attemptId, itemId, value, latency === null ? null : Math.max(0, Math.min(latency, 4294967295)), now],
    );
    const answers = await loadAnswers(tx, attemptId);
    const step = engine.nextStep({ seed: attempt.seed, answers });
    if (!step) {
      await tx.query(
        "UPDATE attempts SET status = 'completed', finished_at = ?, current_item = NULL, current_kind = NULL, current_shown_at = NULL, last_activity_at = ? WHERE id = ?",
        [now, now, attemptId],
      );
      return { done: true };
    }
    await tx.query(
      'UPDATE attempts SET current_item = ?, current_kind = ?, current_shown_at = ?, last_activity_at = ? WHERE id = ?',
      [step.itemId, step.kind, now, now, attemptId],
    );
    return { done: false };
  });
}

/** رویداد امنیتی سمت مراجع (خروج از صفحه، کپی و…) را ثبت می‌کند. فقط شمارنده‌ی نشانه است. */
async function recordIntegrityEvent(attemptId, type) {
  if (!ALLOWED_EVENTS.has(type)) return false;
  return db.withTransaction(async (tx) => {
    const attempt = await tx.one('SELECT id, center_id, status, integrity_events FROM attempts WHERE id = ? FOR UPDATE', [attemptId]);
    if (!attempt || attempt.status !== 'in_progress' || attempt.integrity_events >= MAX_EVENTS) return false;
    await tx.query(
      'INSERT INTO integrity_events (center_id, attempt_id, event_type, created_at) VALUES (?, ?, ?, ?)',
      [attempt.center_id, attemptId, type, new Date()],
    );
    await tx.query('UPDATE attempts SET integrity_events = integrity_events + 1 WHERE id = ?', [attemptId]);
    return true;
  });
}

/** گزارش یک آزمون، فقط اگر متعلق به همان مرکز باشد */
async function completedAttemptForCenter(centerId, attemptId) {
  return db.one(
    `SELECT a.*, p.full_name, p.age, p.email, p.phone
     FROM attempts a JOIN participants p ON p.id = a.participant_id AND p.center_id = a.center_id
     WHERE a.id = ? AND a.center_id = ?`,
    [attemptId, centerId],
  );
}

async function answersOf(attemptId) {
  return db.query(
    'SELECT item_id AS itemId, value, latency_ms AS latencyMs FROM answers WHERE attempt_id = ? ORDER BY id',
    [attemptId],
  ).then((rows) => rows.map((r) => ({ itemId: Number(r.itemId), value: Number(r.value), latencyMs: r.latencyMs === null ? null : Number(r.latencyMs) })));
}

async function recentAttemptsForCenter(centerId, limit = 50) {
  return db.query(
    `SELECT a.id, a.status, a.assessment_code, a.started_at, a.finished_at, p.id AS participant_id, p.full_name
     FROM attempts a JOIN participants p ON p.id = a.participant_id AND p.center_id = a.center_id
     WHERE a.center_id = ? ORDER BY a.id DESC LIMIT ?`,
    [centerId, Number(limit)],
  );
}

module.exports = {
  ATTEMPT_TTL_MS,
  currentStep,
  submitAnswer,
  recordIntegrityEvent,
  completedAttemptForCenter,
  answersOf,
  recentAttemptsForCenter,
};
