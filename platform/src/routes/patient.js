/**
 * patient.js — جریان آزمون بیمار (از دید بیمار)
 * - باز کردن لینک QR با توکن
 * - ثبت‌نام اجباری قبل از شروع آزمون
 * - نمایش سوالات به‌صورت انطباق‌پذیر (بدون پشت‌سرهم‌پرسش)
 * - ضدتقلب: رویدادها، زمان‌سنجی، محدودیت‌ها
 * - ثبت پاسخ‌ها + محاسبه نهایی + گزارش
 */
'use strict';

const express = require('express');
const { body, validationResult } = require('express-validator');

const { query, queryOne, withTransaction } = require('../db/pool');
const engine = require('../services/examEngine');
const scoring = require('../services/scoring');
const antiCheat = require('../middleware/antiCheat');
const neoFFI = require('../services/neoFFI');

const router = express.Router();

/** بارگذاری جلسه با توکن (فقط pending یا in_progress) */
async function loadSession(token) {
  const s = await queryOne(
    `SELECT s.*, p.full_name AS patient_name, p.phone AS patient_phone, t.code AS test_code,
            t.min_per_factor, t.max_per_factor, t.reserve_additional, t.total_max, t.confidence_threshold
     FROM exam_sessions s
     LEFT JOIN patients p ON p.id = s.patient_id
     JOIN tests t ON t.id = s.test_id
     WHERE s.token = ? AND s.status IN ('pending','in_progress')`,
    [token]
  );
  return s;
}

/** بارگذاری برنامه سوالات جلسه (در صورت نیاز می‌سازد) */
async function ensurePlan(session) {
  if (session.item_plan) {
    try { return JSON.parse(session.item_plan); } catch (_) {}
  }
  const factors = await query(`SELECT id, code, name FROM factors WHERE test_id = ? ORDER BY position`, [session.test_id]);
  const items = await query(
    `SELECT id, factor_id, kind, keying FROM items WHERE test_id = ? AND is_active = 1`,
    [session.test_id]
  );
  const vals = await query(
    `SELECT id, check_type AS \`check\`, expected_value AS expected, related_factor AS relatedFactor
     FROM items WHERE test_id = ? AND kind = 'validation' AND is_active = 1 ORDER BY position`,
    [session.test_id]
  );
  const testCfg = {
    min_per_factor: session.min_per_factor,
    max_per_factor: session.max_per_factor,
    reserve_additional: session.reserve_additional,
    total_max: session.total_max,
    confidence_threshold: session.confidence_threshold,
  };
  const plan = engine.buildPlan(testCfg, factors, items, vals);
  await query(`UPDATE exam_sessions SET item_plan = ? WHERE id = ?`, [JSON.stringify(plan), session.id]);
  return plan;
}

/** محاسبه اطمینان فعلی از پاسخ‌های ثبت‌شده */
async function computeConfidences(session, plan, factors) {
  const answers = await query(
    `SELECT item_id, value FROM session_answers WHERE session_id = ?`,
    [session.id]
  );
  const answerByItem = {};
  answers.forEach((a) => { answerByItem[a.item_id] = a.value; });
  const confidences = {};
  const testCfg = {
    min_per_factor: session.min_per_factor,
    max_per_factor: session.max_per_factor,
    confidence_threshold: session.confidence_threshold,
  };
  for (const f of factors) {
    const keyed = [];
    for (const e of plan) {
      if (e.factor_id !== f.id || e.kind !== 'standard') continue;
      if (!(e.item_id in answerByItem)) continue;
      keyed.push(e.reverse ? 4 - answerByItem[e.item_id] : answerByItem[e.item_id]);
    }
    const alphaProxy = keyed.length >= testCfg.min_per_factor
      ? 0.75 + Math.min(0.2, ((keyed.length - testCfg.min_per_factor) / (testCfg.max_per_factor || 50)) * 0.4)
      : null;
    confidences[f.id] = scoring.computeConfidence(alphaProxy, keyed.length, testCfg.min_per_factor, scoring.variance(keyed));
  }
  return { confidences, answerByItem };
}

/** ساخت payload سوال بعدی برای کلاینت */
function buildQuestionPayload(entry, itemRow) {
  return {
    item_id: entry.item_id,
    kind: entry.kind,
    factor: entry.factor_id || null,
    text: itemRow ? itemRow.text : '',
    options: neoFFI.SCALE, // برچسب‌های 0..4
    check: entry.check || null,
  };
}

/* ============ باز کردن لینک آزمون ============ */

router.get('/:token', async (req, res) => {
  try {
    const session = await loadSession(req.params.token);
    if (!session) {
      return res.status(404).render('exam/closed', { title: 'آزمون در دسترس نیست', message: 'این لینک آزمون معتبر نیست یا منقضی شده است. با مرکز خود تماس بگیرید.' });
    }
    if (session.status === 'in_progress' && session.registered_at) {
      // ادامه آزمون
      return res.redirect(`/exam/${session.token}/take`);
    }
    // صفحه ثبت‌نام اجباری
    return res.render('exam/register', {
      title: 'ثبت‌نام قبل از آزمون',
      token: session.token,
      testTitle: session.test_title || 'آزمون',
      patientName: session.patient_name || '',
      error: null,
      user: null,
    });
  } catch (e) {
    console.error(e);
    res.status(500).render('error', { title: 'خطا', message: 'خطای داخلی سرور.' });
  }
});

/** ثبت‌نام اجباری */
router.post(
  '/:token/register',
  [
    body('full_name').trim().isLength({ min: 2 }).withMessage('نام و نام خانوادگی الزامی است.'),
    body('age').optional({ values: 'falsy' }).isInt({ min: 5, max: 100 }).withMessage('سن نامعتبر است.'),
  ],
  async (req, res) => {
    const errors = validationResult(req);
    const token = req.params.token;
    let session = null;
    try {
      session = await loadSession(token);
      if (!session) return res.status(404).render('exam/closed', { title: 'آزمون در دسترس نیست', message: 'لینک نامعتبر است.' });
      if (errors.isEmpty()) {
        const { full_name, age, gender, education } = req.body;
        await query(
          `UPDATE exam_sessions SET registered_at = NOW(), patient_snapshot = ?, status = 'in_progress', started_at = NOW()
           WHERE id = ? AND status = 'pending'`,
          [JSON.stringify({ full_name, age: age || null, gender: gender || null, education: education || null }), session.id]
        );
        return res.redirect(`/exam/${token}/take`);
      }
    } catch (e) {
      console.error(e);
      return res.status(500).render('error', { title: 'خطا', message: 'خطای داخلی سرور.' });
    }
    return res.render('exam/register', {
      title: 'ثبت‌نام قبل از آزمون',
      token,
      testTitle: session.test_title || 'آزمون',
      patientName: session.patient_name || '',
      error: errors.array()[0].msg,
      values: req.body,
      user: null,
    });
  }
);

/* ============ صفحه اجرای آزمون ============ */

router.get('/:token/take', async (req, res) => {
  try {
    const session = await loadSession(req.params.token);
    if (!session || session.status !== 'in_progress') {
      return res.status(404).render('exam/closed', { title: 'آزمون در دسترس نیست', message: 'لینک نامعتبر است یا آزمون تمام شده است.' });
    }
    if (antiCheat.isSessionExpired(session.started_at)) {
      await query(`UPDATE exam_sessions SET status = 'expired' WHERE id = ?`, [session.id]);
      return res.render('exam/closed', { title: 'زمان آزمون تمام شد', message: 'مدت مجاز آزمون به پایان رسیده است. با مرکز خود تماس بگیرید.' });
    }
    const plan = await ensurePlan(session);
    const factors = await query(`SELECT id, code, name FROM factors WHERE test_id = ? ORDER BY position`, [session.test_id]);
    const { confidences, answerByItem } = await computeConfidences(session, plan, factors);
    const answeredIds = new Set(Object.keys(answerByItem).map(Number)); // تبدیل به عدد برای تطبیق با item_id
    // شمارنده پیشرفت
    const totalStandard = plan.filter((p) => p.kind === 'standard').length;
    const answeredStandard = plan.filter((p) => p.kind === 'standard' && answeredIds.has(p.item_id)).length;

    res.render('exam/take', {
      title: 'آزمون در حال انجام',
      token: session.token,
      testTitle: 'آزمون شخصیت (NEO فرم بلند)',
      progress: { answered: answeredStandard, total: totalStandard },
      antiCheat: {
        flagLimit: antiCheat.FLAG_LIMIT,
        minSeconds: antiCheat.MIN_ANSWER_SECONDS,
      },
      user: null,
    });
  } catch (e) {
    console.error(e);
    res.status(500).render('error', { title: 'خطا', message: 'خطای داخلی سرور.' });
  }
});

/* ============ API آزمون (کلاینت) ============ */

/** دریافت سوال بعدی */
router.get('/:token/question', async (req, res) => {
  try {
    const session = await loadSession(req.params.token);
    if (!session || session.status !== 'in_progress') return res.status(404).json({ error: 'جلسه یافت نشد.' });
    if (antiCheat.isSessionExpired(session.started_at)) {
      await query(`UPDATE exam_sessions SET status = 'expired' WHERE id = ?`, [session.id]);
      return res.status(410).json({ error: 'زمان آزمون تمام شد.', finished: true });
    }
    const plan = await ensurePlan(session);
    const factors = await query(`SELECT id, code, name FROM factors WHERE test_id = ? ORDER BY position`, [session.test_id]);
    const { confidences, answerByItem } = await computeConfidences(session, plan, factors);
    const answeredIds = new Set(Object.keys(answerByItem).map(Number)); // تبدیل به عدد برای تطبیق با item_id

    // قاعده بدون پشت‌سرهم: پارامتر آخرین پاسخ استاندارد
    let lastFactor = null;
    for (let i = plan.length - 1; i >= 0; i--) {
      const e = plan[i];
      if (e.kind === 'standard' && answeredIds.has(e.item_id)) { lastFactor = e.factor_id; break; }
    }

    const entry = engine.getNextQuestion(plan, answeredIds, lastFactor, confidences, {
      min_per_factor: session.min_per_factor,
      max_per_factor: session.max_per_factor,
      confidence_threshold: session.confidence_threshold,
    }, factors);

    if (!entry) {
      // پایان آزمون → محاسبه نهایی
      await finalizeSession(session, plan, factors, answerByItem);
      return res.json({ finished: true });
    }

    const itemRow = await queryOne(`SELECT id, text FROM items WHERE id = ?`, [entry.item_id]);
    const totalStandard = plan.filter((p) => p.kind === 'standard').length;
    const answeredStandard = plan.filter((p) => p.kind === 'standard' && answeredIds.has(p.item_id)).length;
    return res.json({
      finished: false,
      question: buildQuestionPayload(entry, itemRow),
      progress: { answered: answeredStandard, total: totalStandard },
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'خطای داخلی سرور.' });
  }
});

/** ثبت پاسخ */
router.post('/:token/answer', async (req, res) => {
  try {
    const session = await loadSession(req.params.token);
    if (!session || session.status !== 'in_progress') return res.status(404).json({ error: 'جلسه یافت نشد.' });
    const { item_id, value, elapsed_ms } = req.body;
    const v = Number(value);
    if (!item_id || !Number.isInteger(v) || v < 0 || v > 4) {
      return res.status(400).json({ error: 'پاسخ نامعتبر است.' });
    }
    // اعتبارسنجی زمان پاسخ
    const seconds = (Number(elapsed_ms) || 0) / 1000;
    const timingError = antiCheat.validateTiming(seconds);
    if (timingError) {
      const flags = await antiCheat.logEvent(session.id, seconds < antiCheat.MIN_ANSWER_SECONDS ? 'timeout_low' : 'timeout_high', { item_id, seconds });
      return res.status(422).json({ error: timingError, flags });
    }
    // جلوگیری از پاسخ تکراری
    const existing = await queryOne(`SELECT id FROM session_answers WHERE session_id = ? AND item_id = ?`, [session.id, item_id]);
    if (existing) return res.status(409).json({ error: 'این سوال قبلاً پاسخ داده شده است.' });
    // مالکیت سوال نسبت به جلسه
    const plan = await ensurePlan(session);
    const entry = plan.find((p) => p.item_id === Number(item_id) || p.item_id === item_id);
    if (!entry) return res.status(400).json({ error: 'سوال متعلق به این جلسه نیست.' });

    await query(
      `INSERT INTO session_answers (session_id, item_id, value, elapsed_ms, created_at)
       VALUES (?, ?, ?, ?, NOW())`,
      [session.id, item_id, v, Math.round(seconds * 1000)]
    );
    await query(`UPDATE exam_sessions SET answered_count = answered_count + 1 WHERE id = ?`, [session.id]);
    return res.json({ ok: true });
  } catch (e) {
    if (e.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'این سوال قبلاً پاسخ داده شده است.' });
    console.error(e);
    res.status(500).json({ error: 'خطای داخلی سرور.' });
  }
});

/** ثبت رویداد تقلب */
router.post('/:token/event', async (req, res) => {
  try {
    const session = await loadSession(req.params.token);
    if (!session || session.status !== 'in_progress') return res.status(404).json({ error: 'جلسه یافت نشد.' });
    const { type, meta } = req.body;
    const flags = await antiCheat.logEvent(session.id, type, meta);
    return res.json({ ok: true, flags, flagLimit: antiCheat.FLAG_LIMIT });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'خطای داخلی سرور.' });
  }
});

/** پایان دادن دستی توسط بیمار */
router.post('/:token/finish', async (req, res) => {
  try {
    const session = await loadSession(req.params.token);
    if (!session) return res.status(404).json({ error: 'جلسه یافت نشد.' });
    const plan = await ensurePlan(session);
    const factors = await query(`SELECT id, code, name FROM factors WHERE test_id = ? ORDER BY position`, [session.test_id]);
    const answers = await query(`SELECT item_id, value FROM session_answers WHERE session_id = ?`, [session.id]);
    const answerByItem = {};
    answers.forEach((a) => { answerByItem[a.item_id] = a.value; });
    await finalizeSession(session, plan, factors, answerByItem);
    return res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'خطای داخلی سرور.' });
  }
});

/* ============ محاسبه نهایی و گزارش ============ */

async function finalizeSession(session, plan, factors, answerByItem) {
  // جمع‌آوری پاسخ‌ها با اطلاعات keying از برنامه
  const answers = [];
  for (const e of plan) {
    if (!(e.item_id in answerByItem)) continue;
    answers.push({
      item_id: e.item_id,
      factor_id: e.factor_id,
      kind: e.kind,
      value: answerByItem[e.item_id],
      reverse: !!e.reverse,
      check: e.check || null,
      expected: e.expected !== undefined ? e.expected : null,
    });
  }
  const validationItems = plan.filter((p) => p.kind === 'validation').map((p) => ({
    id: p.item_id, check: p.check, expected: p.expected, relatedFactor: p.relatedFactor,
  }));
  const testCfg = {
    min_per_factor: session.min_per_factor,
    max_per_factor: session.max_per_factor,
    confidence_threshold: session.confidence_threshold,
  };
  const report = scoring.scoreSession({ factors, answers, test: testCfg, validationItems });
  const flags = await queryOne(
    `SELECT COUNT(*) c FROM session_events WHERE session_id = ? AND type IN ('tab_switch','copy','paste','right_click','blur','devtools','timeout_low','timeout_high')`,
    [session.id]
  );

  await withTransaction(async (conn) => {
    // فقط یک‌بار نهایی شود
    const [cur] = await conn.query(`SELECT status FROM exam_sessions WHERE id = ? FOR UPDATE`, [session.id]);
    if (cur[0] && (cur[0].status === 'completed' || cur[0].status === 'cancelled')) return;
    await conn.query(
      `INSERT INTO reports (session_id, center_id, patient_id, test_id, scores, confidence, warnings, warnings_count, overall_score, overall_confidence, flag_count, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())
       ON DUPLICATE KEY UPDATE scores = VALUES(scores), confidence = VALUES(confidence), warnings = VALUES(warnings),
         warnings_count = VALUES(warnings_count), overall_score = VALUES(overall_score), overall_confidence = VALUES(overall_confidence)`,
      [
        session.id, session.center_id, session.patient_id, session.test_id,
        JSON.stringify(report.scores), JSON.stringify(report.confidence),
        JSON.stringify(report.warnings), report.warningsCount,
        report.overall, report.overallConfidence,
        Number(flags ? flags.c : 0),
      ]
    );
    await conn.query(`UPDATE exam_sessions SET status = 'completed', completed_at = NOW() WHERE id = ?`, [session.id]);
  });
}

module.exports = router;
