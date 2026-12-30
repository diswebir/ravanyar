/**
 * patient.js — جریان آزمون بیمار (از طریق لینک/QR و توکن یک‌بارمصرف)
 *  - ثبت‌نام اجباری قبل از آزمون
 *  - ترتیب سوال‌ها فقط توسط موتور تعیین می‌شود (پاسخ خارج از ترتیب پذیرفته نمی‌شود)
 *  - پاسخ‌های خیلی سریع/کند پرچم می‌خورند؛ رد نمی‌شوند
 *  - پایان: موتور سوالی نداشته باشد → نمره‌دهی، گزارش، وضعیت completed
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
const EDUCATION = ['diploma', 'bs', 'ms', 'phd', 'other'];
const GENDERS = ['male', 'female'];

function closed(res, status, title, message) {
  return res.status(status).render('exam/closed', { title, message });
}

/** جلسه فعال با توکن (pending یا in_progress) */
async function loadSession(token) {
  return queryOne(
    `SELECT s.*, TIMESTAMPDIFF(SECOND, s.started_at, NOW()) AS elapsed_s,
            p.full_name AS patient_name, t.title AS test_title, t.code AS test_code,
            t.min_per_factor, t.max_per_factor, t.confidence_threshold, t.total_max
       FROM exam_sessions s
       LEFT JOIN patients p ON p.id = s.patient_id
       JOIN tests t ON t.id = s.test_id
      WHERE s.token = ? AND s.status IN ('pending','in_progress')`,
    [token]
  );
}

async function loadFactors(testId) {
  return query(`SELECT id, code, name FROM factors WHERE test_id = ? ORDER BY position`, [testId]);
}

/** برنامه سوالات جلسه (یک‌بار ساخته و ذخیره می‌شود) */
async function ensurePlan(session) {
  const saved = parseJsonCol(session.item_plan, null);
  if (Array.isArray(saved) && saved.length) return saved;
  const factors = await loadFactors(session.test_id);
  const items = await query(
    `SELECT id, factor_id, keying FROM items WHERE test_id = ? AND kind = 'standard' AND is_active = 1 ORDER BY id`,
    [session.test_id]
  );
  const vals = await query(
    `SELECT id, check_type AS \`check\`, expected_value AS expected, related_factor AS relatedFactor
       FROM items WHERE test_id = ? AND kind = 'validation' AND is_active = 1 ORDER BY position`,
    [session.test_id]
  );
  const plan = engine.buildPlan(
    { max_per_factor: session.max_per_factor, total_max: session.total_max },
    factors,
    items,
    vals
  );
  await query(`UPDATE exam_sessions SET item_plan = ? WHERE id = ? AND item_plan IS NULL`, [JSON.stringify(plan), session.id]);
  // برنامه ذخیره‌شده (شاید توسط درخواست همزمان نوشته شده باشد) مرجع نهایی است
  const [stored] = await query(`SELECT item_plan FROM exam_sessions WHERE id = ?`, [session.id]);
  const finalPlan = stored ? parseJsonCol(stored.item_plan, null) : null;
  return Array.isArray(finalPlan) && finalPlan.length ? finalPlan : plan;
}

/** وضعیت کامل جلسه: پاسخ‌ها، دقت عامل‌ها، سوال بعدی و پیشرفت */
async function getState(session) {
  const plan = await ensurePlan(session);
  const factors = await loadFactors(session.test_id);
  const rows = await query(`SELECT item_id, value FROM session_answers WHERE session_id = ? ORDER BY id`, [session.id]);
  const answerByItem = {};
  for (const r of rows) answerByItem[Number(r.item_id)] = Number(r.value);
  const answeredIds = new Set(Object.keys(answerByItem).map(Number));
  const lastItemId = rows.length ? Number(rows[rows.length - 1].item_id) : null;
  const cfg = { min_per_factor: session.min_per_factor, confidence_threshold: Number(session.confidence_threshold) };
  const states = scoring.computeFactorStates(factors, plan, answerByItem, cfg);
  const next = engine.nextQuestion(plan, answeredIds, states, lastItemId);

  const perFactor = factors.map((f) => ({
    id: f.id,
    progress: Math.min(1, states[f.id].confidence / cfg.confidence_threshold),
    reliable: states[f.id].reliable,
  }));
  const progress = Math.round(
    (perFactor.reduce((s, x) => s + (x.reliable ? 1 : Math.min(0.97, x.progress)), 0) / perFactor.length) * 100
  );
  return { plan, factors, answerByItem, answeredIds, states, next, progress, answered: answeredIds.size };
}

/** پایان دادن جلسه: نمره‌دهی + گزارش (یک‌بار، تراکنشی) */
async function finalizeSession(session, state) {
  const answers = [];
  for (const e of state.plan) {
    if (!(e.item_id in state.answerByItem)) continue;
    answers.push({
      item_id: e.item_id,
      factor_id: e.factor_id,
      kind: e.kind,
      value: state.answerByItem[e.item_id],
      reverse: !!e.reverse,
      check: e.check || null,
      expected: e.expected === undefined ? null : e.expected,
      relatedFactor: e.relatedFactor || null,
    });
  }
  const report = scoring.scoreSession({ factors: state.factors, answers });
  const flagsRow = await queryOne(
    `SELECT COUNT(*) AS c FROM session_events WHERE session_id = ? AND type IN (${antiCheat.FLAG_TYPES.map(() => '?').join(',')})`,
    [session.id, ...antiCheat.FLAG_TYPES]
  );

  await withTransaction(async (conn) => {
    const [[cur]] = await conn.query(`SELECT status FROM exam_sessions WHERE id = ? FOR UPDATE`, [session.id]);
    if (!cur || cur.status === 'completed') return;
    await conn.query(
      `INSERT INTO reports (session_id, center_id, patient_id, test_id, scores, confidence, warnings, warnings_count,
                            overall_score, overall_confidence, flag_count, total_items, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())`,
      [
        session.id, session.center_id, session.patient_id, session.test_id,
        JSON.stringify(report.scores), JSON.stringify(report.confidence),
        JSON.stringify({ items: report.warnings, validity: report.validity }), report.warningsCount,
        report.overall ?? 0, report.overallConfidence ?? 0, Number(flagsRow.c), report.answeredTotal,
      ]
    );
    await conn.query(`UPDATE exam_sessions SET status = 'completed', completed_at = NOW() WHERE id = ?`, [session.id]);
  });
}

/* ================= صفحات ================= */

router.get('/:token', async (req, res) => {
  try {
    const session = await loadSession(req.params.token);
    if (!session) return closed(res, 404, 'لینک آزمون در دسترس نیست', 'این لینک معتبر نیست، پایان یافته یا قبلاً استفاده شده است. با مرکز خود تماس بگیرید.');
    if (session.status === 'in_progress') return res.redirect(`/exam/${session.token}/take`);
    return res.render('exam/register', {
      title: 'ثبت‌نام قبل از آزمون',
      token: session.token,
      testTitle: session.test_title,
      patientName: session.patient_name || '',
      error: null,
      values: {},
    });
  } catch (e) {
    console.error(e);
    res.status(500).render('error', { title: 'خطا', message: 'خطای داخلی سرور.' });
  }
});

router.post(
  '/:token/register',
  [
    body('full_name').trim().isLength({ min: 2, max: 150 }).withMessage('نام و نام خانوادگی را کامل وارد کنید.'),
    body('age').optional({ values: 'falsy' }).isInt({ min: 5, max: 100 }).withMessage('سن باید بین ۵ تا ۱۰۰ باشد.'),
    body('gender').optional({ values: 'falsy' }).isIn(GENDERS).withMessage('جنسیت نامعتبر است.'),
    body('education').optional({ values: 'falsy' }).isIn(EDUCATION).withMessage('تحصیلات نامعتبر است.'),
  ],
  async (req, res) => {
    const token = req.params.token;
    try {
      const session = await loadSession(token);
      if (!session) return closed(res, 404, 'لینک آزمون در دسترس نیست', 'این لینک معتبر نیست یا قبلاً استفاده شده است.');
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.render('exam/register', {
          title: 'ثبت‌نام قبل از آزمون', token, testTitle: session.test_title,
          patientName: session.patient_name || '', error: errors.array()[0].msg, values: req.body,
        });
      }
      const b = req.body;
      const snapshot = {
        full_name: String(b.full_name).trim(),
        age: b.age ? Number(b.age) : null,
        gender: GENDERS.includes(b.gender) ? b.gender : null,
        education: EDUCATION.includes(b.education) ? b.education : null,
        registered_at: new Date().toISOString(),
      };
      await query(
        `UPDATE exam_sessions SET patient_snapshot = ?, status = 'in_progress', registered_at = NOW(), started_at = NOW()
          WHERE id = ? AND status = 'pending'`,
        [JSON.stringify(snapshot), session.id]
      );
      return res.redirect(`/exam/${token}/take`);
    } catch (e) {
      console.error(e);
      return res.status(500).render('error', { title: 'خطا', message: 'خطای داخلی سرور.' });
    }
  }
);

router.get('/:token/take', async (req, res) => {
  try {
    const session = await loadSession(req.params.token);
    if (!session || session.status !== 'in_progress') {
      return closed(res, 404, 'آزمون در دسترس نیست', 'این لینک معتبر نیست یا آزمون پایان یافته است.');
    }
    if (antiCheat.isExpiredSeconds(session.elapsed_s)) {
      await query(`UPDATE exam_sessions SET status = 'expired' WHERE id = ?`, [session.id]);
      return closed(res, 410, 'مهلت آزمون تمام شد', 'مدت مجاز این آزمون به پایان رسیده است. با مرکز خود تماس بگیرید.');
    }
    return res.render('exam/take', {
      title: 'آزمون در حال انجام',
      token: session.token,
      testTitle: session.test_title,
      antiCheat: { flagLimit: antiCheat.FLAG_LIMIT },
    });
  } catch (e) {
    console.error(e);
    res.status(500).render('error', { title: 'خطا', message: 'خطای داخلی سرور.' });
  }
});

/* ================= API آزمون ================= */

router.get('/:token/question', async (req, res) => {
  try {
    const session = await loadSession(req.params.token);
    if (!session || session.status !== 'in_progress') return res.status(404).json({ error: 'جلسه آزمون فعال نیست.' });
    if (antiCheat.isExpiredSeconds(session.elapsed_s)) {
      await query(`UPDATE exam_sessions SET status = 'expired' WHERE id = ?`, [session.id]);
      return res.status(410).json({ error: 'مهلت آزمون تمام شد.', finished: true });
    }
    const state = await getState(session);
    if (!state.next) {
      await finalizeSession(session, state);
      return res.json({ finished: true, progress: { percent: 100, answered: state.answered } });
    }
    const item = await queryOne(`SELECT id, text FROM items WHERE id = ?`, [state.next.item_id]);
    return res.json({
      finished: false,
      question: {
        item_id: state.next.item_id,
        kind: state.next.kind,
        text: item ? item.text : '',
        scale: neoFFI.SCALE,
      },
      progress: { percent: state.progress, answered: state.answered },
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'خطای داخلی سرور.' });
  }
});

router.post('/:token/answer', async (req, res) => {
  try {
    const session = await loadSession(req.params.token);
    if (!session || session.status !== 'in_progress') return res.status(404).json({ error: 'جلسه آزمون فعال نیست.' });
    if (antiCheat.isExpiredSeconds(session.elapsed_s)) return res.status(410).json({ error: 'مهلت آزمون تمام شد.', finished: true });

    const itemId = Number(req.body.item_id);
    const value = Number(req.body.value);
    if (!Number.isInteger(itemId) || itemId <= 0 || !Number.isInteger(value) || value < 0 || value > 4) {
      return res.status(400).json({ error: 'پاسخ نامعتبر است.' });
    }
    const seconds = Math.max(0, Math.min(Number(req.body.elapsed_ms) || 0, antiCheat.MAX_SESSION_MS)) / 1000;

    // ترتیب سوال‌ها فقط توسط موتور تعیین می‌شود
    const state = await getState(session);
    if (!state.next) return res.status(409).json({ error: 'آزمون به پایان رسیده است.', finished: true });
    if (state.next.item_id !== itemId) {
      return res.status(409).json({ error: 'این سوال دیگر فعال نیست؛ صفحه بازخوانی می‌شود.' });
    }

    const timing = antiCheat.classifyTiming(seconds);
    let flags;
    if (timing) flags = await antiCheat.logEvent(session.id, timing, { item_id: itemId, seconds: Math.round(seconds) });

    await query(
      `INSERT INTO session_answers (session_id, item_id, value, elapsed_ms, created_at) VALUES (?, ?, ?, ?, NOW())`,
      [session.id, itemId, value, Math.round(seconds * 1000)]
    );
    await query(`UPDATE exam_sessions SET answered_count = answered_count + 1 WHERE id = ?`, [session.id]);
    return res.json({ ok: true, flagged: !!timing, flags: flags === undefined ? undefined : flags });
  } catch (e) {
    if (e.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'این سوال قبلاً پاسخ داده شده است.' });
    console.error(e);
    res.status(500).json({ error: 'خطای داخلی سرور.' });
  }
});

router.post('/:token/event', async (req, res) => {
  try {
    const session = await loadSession(req.params.token);
    if (!session || session.status !== 'in_progress') return res.status(404).json({ error: 'جلسه آزمون فعال نیست.' });
    const type = String(req.body.type || '');
    const flags = await antiCheat.logEvent(session.id, type, req.body.meta || {});
    return res.json({ ok: true, flags, flagLimit: antiCheat.FLAG_LIMIT });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'خطای داخلی سرور.' });
  }
});

/** پایان صریح (معمولاً وقتی سوال تمام شده است؛ idempotent) */
router.post('/:token/finish', async (req, res) => {
  try {
    const session = await loadSession(req.params.token);
    if (!session) return res.json({ ok: true, finished: true });
    const state = await getState(session);
    if (state.next) return res.status(409).json({ error: 'هنوز سوال‌هایی باقی مانده است.' });
    await finalizeSession(session, state);
    return res.json({ ok: true, finished: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'خطای داخلی سرور.' });
  }
});

module.exports = router;
