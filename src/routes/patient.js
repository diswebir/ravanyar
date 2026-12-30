'use strict';
/*
 * مسیرهای عمومی آزمون‌دهنده (با توکن QR). هیچ اطلاعات مرکز یا دیگران نمایش داده نمی‌شود.
 * ضد تقلب سمت سرور: ترتیب و زمان‌سنجی در سرور؛ هر سؤال فقط همان یک کد را می‌پذیرد؛
 * پاسخ تکراری/بازگشت رد می‌شود؛ تکمیل آزمون زیر قفل ردیف انجام می‌شود.
 */
const express = require('express');
const db = require('../db');
const { tx } = require('../middleware-utils');
const { nextQuestion, computeResult } = require('../engine');
const { BANK, LIKERT } = require('../items');
const { audit } = require('../audit');

const router = express.Router();
const TOKEN_RE = /^[a-f0-9]{48}$/;
const IN_PROGRESS_MAX_HOURS = 6;
const BANK_SIZE = BANK.length; // سقف واقعی؛ آزمون تطبیقی ممکن است زودتر تمام شود

async function getByToken(token) {
  if (!TOKEN_RE.test(token)) return null;
  return db.one(`SELECT a.*, p.full_name, p.consent_at FROM assessments a
    JOIN patients p ON p.id = a.patient_id AND p.center_id = a.center_id WHERE a.token = ?`, [token]);
}

// پیش از شروع: مهلت لینک؛ بعد از شروع: حداکثر چند ساعت برای تکمیل
async function isDead(a) {
  const now = Date.now();
  if (a.status === 'pending') return new Date(a.expires_at).getTime() < now;
  if (a.status === 'in_progress') {
    return !!a.started_at && now - new Date(a.started_at).getTime() > IN_PROGRESS_MAX_HOURS * 3600 * 1000;
  }
  return a.status === 'expired';
}

async function markExpired(a) {
  await db.query("UPDATE assessments SET status = 'expired' WHERE id = ? AND status IN ('pending','in_progress')", [a.id]);
}

function page(res, view, data) {
  res.render(view, { title: 'آزمون', testMode: false, ...data });
}

function notFound(res, msg) {
  return res.status(404).render('error', { title: 'لینک نامعتبر', message: msg || 'این لینک معتبر نیست یا منقضی شده است.' });
}

router.get('/:token', async (req, res, next) => {
  try {
    const a = await getByToken(req.params.token);
    if (!a) return notFound(res);
    if (a.status === 'completed') {
      return page(res, 'patient-message', { heading: 'آزمون شما ثبت شد', text: 'پاسخ‌های شما با موفقیت ذخیره شد. نتیجه را مرکز درمانی با شما در میان می‌گذارد. می‌توانید این صفحه را ببندید.', ok: true });
    }
    if (await isDead(a)) {
      await markExpired(a);
      return page(res, 'patient-message', { heading: 'مهلت این لینک گذشته است', text: 'لطفاً از منشی مرکز بخواهید QR جدیدی بسازد.', ok: false });
    }
    if (!a.consent_at) return page(res, 'patient-register', { token: a.token, error: null, name: a.full_name, year: '', gender: '' });
    return res.redirect(`/t/${a.token}/q`);
  } catch (e) { next(e); }
});

router.post('/:token/register', async (req, res, next) => {
  try {
    const a = await getByToken(req.params.token);
    if (!a || a.status !== 'pending' || (await isDead(a))) return notFound(res);
    const b = req.body;
    const year = parseInt(b.birth_year, 10);
    const gender = ['female', 'male', 'other'].includes(b.gender) ? b.gender : null;
    const name = String(b.full_name || '').trim().slice(0, 160);
    const fail = (msg) => page(res, 'patient-register', { token: a.token, error: msg, name: name || a.full_name, year: b.birth_year || '', gender: b.gender || '' });
    if (name.length < 2) return fail('نام و نام خانوادگی را وارد کنید.');
    if (!(year >= 1920 && year <= new Date().getFullYear())) return fail('سال تولد معتبر نیست.');
    if (!gender) return fail('جنسیت را انتخاب کنید.');
    if (b.consent !== 'yes') return fail('برای ادامه باید با ثبت و استفاده از پاسخ‌ها برای ارزیابی موافقت کنید.');
    await db.query('UPDATE patients SET full_name = ?, birth_year = ?, gender = ?, consent_at = NOW() WHERE id = ? AND center_id = ?',
      [name, year, gender, a.patient_id, a.center_id]);
    res.redirect(`/t/${a.token}/q`);
  } catch (e) { next(e); }
});

async function responsesOf(conn, assessmentId) {
  const [rows] = await conn.query('SELECT item_code, value, rt_ms FROM responses WHERE assessment_id = ? ORDER BY seq', [assessmentId]);
  return rows;
}

// نمره‌گذاری و بستن آزمون؛ باید داخل تراکنش و با همان اتصال (زیر قفل ردیف) اجرا شود
async function finalize(conn, a) {
  const result = computeResult(await responsesOf(conn, a.id), a.seed);
  await conn.query(
    "UPDATE assessments SET status = 'completed', completed_at = NOW(), current_code = NULL, current_shown_at = NULL, result_json = ?, validity = ? WHERE id = ?",
    [JSON.stringify(result), result.validity.status, a.id]);
}

router.get('/:token/q', async (req, res, next) => {
  try {
    const a = await getByToken(req.params.token);
    if (!a) return notFound(res);
    if (a.status === 'completed') return res.redirect(`/t/${a.token}`);
    if (!['pending', 'in_progress'].includes(a.status) || !a.consent_at) return res.redirect(`/t/${a.token}`);
    if (await isDead(a)) {
      await markExpired(a);
      return res.redirect(`/t/${a.token}`);
    }
    if (a.status === 'pending') {
      await db.query("UPDATE assessments SET status = 'in_progress', started_at = NOW() WHERE id = ? AND status = 'pending'", [a.id]);
    }

    const resp = await tx(async (conn) => {
      const [[row]] = await conn.query('SELECT * FROM assessments WHERE id = ? FOR UPDATE', [a.id]);
      if (row.status !== 'in_progress') return null;
      const r = await responsesOf(conn, a.id);
      const q = nextQuestion(r, a.seed);
      if (!q) {
        await finalize(conn, row);
        return { done: true, centerId: row.center_id, assessmentId: row.id };
      }
      if (row.current_code !== q.code) {
        await conn.query('UPDATE assessments SET current_code = ?, current_shown_at = NOW(3) WHERE id = ?', [q.code, a.id]);
      }
      const [[fresh]] = await conn.query('SELECT current_shown_at FROM assessments WHERE id = ?', [a.id]);
      return { q, answered: r.length, shownAt: fresh.current_shown_at };
    });

    if (resp && resp.done) {
      await audit(req, 'assessment.complete', { centerId: resp.centerId, target: `assessment:${resp.assessmentId}` });
    }
    if (!resp || resp.done) return res.redirect(`/t/${a.token}`);
    page(res, 'patient-question', {
      testMode: true,
      token: a.token,
      q: resp.q,
      likert: LIKERT,
      progress: { answered: resp.answered, percent: Math.min(99, Math.round((resp.answered / BANK_SIZE) * 100)) },
      error: req.query.err ? 'پاسخ ثبت نشد؛ لطفاً یکی از گزینه‌ها را دوباره انتخاب کنید.' : null,
    });
  } catch (e) { next(e); }
});

router.post('/:token/answer', async (req, res, next) => {
  try {
    const a0 = await getByToken(req.params.token);
    if (!a0 || a0.status !== 'in_progress') return notFound(res);
    const code = String(req.body.code || '').slice(0, 20);
    const value = parseInt(req.body.value, 10);
    const tabs = Math.max(0, Math.min(999, parseInt(req.body.tabs, 10) || 0));
    const knownCode = BANK.some((b) => b.code === code) || /^ATT-\d+$/.test(code);
    if (!(value >= 1 && value <= 5) || !knownCode) {
      return res.redirect(`/t/${a0.token}/q?err=1`);
    }

    const accepted = await tx(async (conn) => {
      const [[a]] = await conn.query('SELECT * FROM assessments WHERE id = ? FOR UPDATE', [a0.id]);
      if (a.status !== 'in_progress' || a.current_code !== code || !a.current_shown_at) return false;
      const [[cnt]] = await conn.query('SELECT COUNT(*) AS n FROM responses WHERE assessment_id = ?', [a.id]);
      const rt = Math.max(0, Date.now() - new Date(a.current_shown_at).getTime());
      await conn.query(
        'INSERT INTO responses (assessment_id, seq, item_code, value, shown_at, answered_at, rt_ms) VALUES (?, ?, ?, ?, ?, NOW(3), ?)',
        [a.id, Number(cnt.n) + 1, code, value, a.current_shown_at, rt]);
      await conn.query('UPDATE assessments SET current_code = NULL, current_shown_at = NULL, tab_switches = GREATEST(tab_switches, ?) WHERE id = ?',
        [tabs, a.id]);
      return true;
    });
    // پاسخ نامعتبر یا تکراری: به سؤال فعلی برمی‌گردیم و پیام خطا نشان داده می‌شود
    res.redirect(`/t/${a0.token}/q${accepted ? '' : '?err=1'}`);
  } catch (e) {
    if (e.code === 'ER_DUP_ENTRY') return res.redirect(`/t/${req.params.token}/q`);
    next(e);
  }
});

module.exports = router;
