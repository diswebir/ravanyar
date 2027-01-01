'use strict';
/*
 * مسیر عمومی آزمون‌دهنده (/t/:token) — بدون نیاز به ورود، بدون نشت هیچ داده کلینیک یا نتایج!
 * ضدتقلب: ترتیب سمت سرور + زمان‌سنجی سرور (DATETIME(3)) + قفل دستگاه با کوکی HTTP-only
 *         + رد پاسخ تکراری/خارج از نوبت + لاگ رویدادهای محیط (tab/blur/copy/fullscreen/devtools).
 */
const express = require('express');
const db = require('../db');
const config = require('../config');
const { randomToken, sha256 } = require('../security');
const { buildSequence, nextQuestion, scoreAssessment } = require('../assessment/engine');
const { BY_CODE, TOTAL_NEO_ITEMS, TOTAL_WITH_ATTENTION } = require('../assessment/items');
const { classifyEvent, summarizeEvents } = require('../services/proctor');
const { syncCoupleCompletion } = require('../services/assessments');
const { audit } = require('../services/audit');
const { getSettings } = require('../services/settings');
const { LIKERT } = require('../utils/format');

const router = express.Router();
const TOKEN_RE = /^[a-f0-9]{48}$/;
const PT_COOKIE = 'rc_pt';
const MAX_ACTIVE_HOURS = 12;

function parseCookies(req) {
  const out = {};
  const raw = req.headers.cookie || '';
  for (const part of raw.split(';')) {
    const i = part.indexOf('=');
    if (i <= 0) continue;
    const k = part.slice(0, i).trim();
    const v = part.slice(i + 1).trim();
    // Bug #9: جلوگیری از کرش URIError با کوکی خراب
    try { out[k] = decodeURIComponent(v); } catch (_) { out[k] = v; }
  }
  return out;
}

function deviceHashOf(req) {
  const cookies = parseCookies(req);
  const val = cookies[PT_COOKIE];
  return val ? sha256(val) : null;
}

function ensureDeviceCookie(req, res) {
  const cookies = parseCookies(req);
  if (cookies[PT_COOKIE]) return cookies[PT_COOKIE];
  const fresh = randomToken(24);
  res.cookie(PT_COOKIE, fresh, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.loadConfig().cookieSecure,
    path: '/t',
    maxAge: 24 * 3600 * 1000,
  });
  return fresh;
}

async function getByToken(token) {
  if (!TOKEN_RE.test(token)) return null;
  return db.one(`
    SELECT a.*, c.full_name, c.gender, c.age, c.education, c.marital_status, c.occupation, c.consent_at,
           cp.partner1_label, cp.partner2_label
    FROM assessments a
    JOIN clients c ON c.id = a.client_id
    LEFT JOIN couples cp ON cp.id = a.couple_id
    WHERE a.token_hash = ?`, [sha256(token)]);
}

function isExpired(a) {
  const now = Date.now();
  if (a.status === 'pending') return new Date(a.expires_at).getTime() < now;
  if (a.status === 'in_progress' && a.started_at) {
    return now - new Date(a.started_at).getTime() > MAX_ACTIVE_HOURS * 3600 * 1000;
  }
  return a.status === 'expired' || a.status === 'cancelled';
}

function showMessage(res, heading, text, ok = false, status = 200) {
  return res.status(status).render('client/message', { title: heading, heading, text, ok, examMode: false });
}

router.get('/:token', async (req, res, next) => {
  try {
    const a = await getByToken(req.params.token);
    if (!a) return showMessage(res, 'لینک نامعتبر است', 'این لینک معتبر نیست یا حذف شده است. لطفاً از منشی کلینیک کد QR جدید بخواهید.', false, 404);
    if (a.status === 'completed') {
      const s = await getSettings();
      return showMessage(res, 'آزمون با موفقیت ثبت شد', s.completion_message || config.DEFAULT_CLINIC.completionMessage, true);
    }
    if (a.status === 'cancelled') {
      return showMessage(res, 'لینک لغو شده است', 'این لینک توسط کلینیک لغو شده است. لطفاً لینک جدید دریافت کنید.', false, 410);
    }
    if (isExpired(a)) {
      await db.query("UPDATE assessments SET status = 'expired' WHERE id = ? AND status IN ('pending','in_progress')", [a.id]);
      return showMessage(res, 'مهلت لینک به پایان رسیده', 'لطفاً از منشی کلینیک درخواست صدور کد QR جدید نمایید.', false, 410);
    }
    if (a.status === 'in_progress') {
      const dev = deviceHashOf(req);
      if (a.device_hash && (!dev || a.device_hash !== dev)) {
        return showMessage(res, 'دستگاه دیگری در حال انجام آزمون است', 'این آزمون روی مرورگر یا دستگاه دیگری باز شده است یا کوکی‌های مرورگر پاک شده‌اند. برای ادامه از همان دستگاه استفاده کنید یا با منشی کلینیک تماس بگیرید.', false, 403);
      }
      return res.redirect(`/t/${req.params.token}/exam`);
    }
    ensureDeviceCookie(req, res);
    res.render('client/register', {
      title: 'ثبت‌نام و شروع آزمون',
      token: req.params.token,
      a,
      error: null,
      examMode: false,
      totalNeo: TOTAL_NEO_ITEMS,
    });
  } catch (err) { next(err); }
});

router.post('/:token/register', async (req, res, next) => {
  try {
    const a = await getByToken(req.params.token);
    if (!a || a.status !== 'pending' || isExpired(a)) {
      return showMessage(res, 'لینک قابل استفاده نیست', 'این لینک قبلاً استفاده شده یا منقضی شده است.', false, 410);
    }
    const b = req.body || {};
    const fullName = String(b.full_name || a.full_name || '').trim().slice(0, 160);
    const gender = ['female', 'male', 'other'].includes(b.gender) ? b.gender : null;
    const age = parseInt(b.age, 10);
    const education = String(b.education || '').trim().slice(0, 100);
    const marital = String(b.marital_status || '').trim().slice(0, 60);
    const occupation = String(b.occupation || '').trim().slice(0, 120);

    const fail = (error) => res.status(400).render('client/register', {
      title: 'ثبت‌نام و شروع آزمون',
      token: req.params.token,
      a: { ...a, full_name: fullName, gender, age: Number.isFinite(age) ? age : '', education, marital_status: marital, occupation },
      error,
      examMode: false,
      totalNeo: TOTAL_NEO_ITEMS,
    });

    if (fullName.length < 2) return fail('نام و نام خانوادگی را کامل وارد کنید.');
    if (!gender) return fail('لطفاً جنسیت را انتخاب کنید.');
    if (!(age >= 12 && age <= 105)) return fail('لطفاً سن معتبر (۱۲ تا ۱۰۵) وارد کنید.');
    if (b.consent !== 'yes') return fail('برای شروع آزمون باید موافقت خود را با رضایت‌نامه آگاهانه تأیید نمایید.');

    // Bug #8: هشدار شفاف اگر مرورگر کوکی‌ها را مسدود کرده است
    const rawDev = parseCookies(req)[PT_COOKIE];
    if (!rawDev) {
      ensureDeviceCookie(req, res);
      return fail('برای حفظ امنیت آزمون، لطفاً کوکی‌های مرورگر را فعال کنید و دوباره دکمه «ثبت مشخصات و شروع آزمون» را بزنید.');
    }
    const devHash = sha256(rawDev);

    const claimed = await db.tx(async (conn) => {
      const [upd] = await conn.query(
        "UPDATE assessments SET status = 'in_progress', started_at = NOW(), last_seen_at = NOW(), device_hash = ? WHERE id = ? AND status = 'pending'",
        [devHash, a.id]
      );
      if (!upd || !upd.affectedRows) return false;
      await conn.query(
        'UPDATE clients SET full_name = ?, gender = ?, age = ?, education = ?, marital_status = ?, occupation = ?, consent_at = NOW() WHERE id = ?',
        [fullName, gender, age, education || null, marital || null, occupation || null, a.client_id]
      );
      return true;
    });
    if (!claimed) {
      return res.redirect(`/t/${req.params.token}`);
    }
    res.redirect(`/t/${req.params.token}/exam`);
  } catch (err) { next(err); }
});

function wantsJson(req) {
  return Boolean(
    (req.headers.accept && req.headers.accept.includes('application/json')) ||
    req.get('x-requested-with') === 'fetch'
  );
}

function computeMilestone(answeredCount, isReviewing) {
  if (isReviewing) return null;
  if (answeredCount === 60) return 'آفرین! یک‌چهارم آزمون را با دقت پشت سر گذاشتید.';
  if (answeredCount === 123) return 'عالی! دقیقاً به نیمه راه رسیدید؛ با همین آرامش ادامه دهید.';
  if (answeredCount === 185) return 'فوق‌العاده است! سه‌چهارم مسیر طی شده و تنها بخش پایانی مانده است.';
  if (answeredCount === 225) return 'تقریباً تمام شد! کمتر از ۲۰ سؤال باقی مانده است.';
  return null;
}

async function buildExamState(conn, assessmentId) {
  const [[row]] = await conn.query('SELECT * FROM assessments WHERE id = ? FOR UPDATE', [assessmentId]);
  if (!row || row.status !== 'in_progress') return { redirect: true };
  const [answeredRows] = await conn.query('SELECT seq, item_code, choice, rt_ms FROM responses WHERE assessment_id = ? ORDER BY seq', [assessmentId]);
  const answeredMap = new Map(answeredRows.map((r) => [r.item_code, r]));
  const seq = buildSequence(row.seed, row.order_mode);

  let q = null;
  let curIdx = -1;
  if (row.current_code) {
    const idx = seq.indexOf(row.current_code);
    if (idx >= 0) {
      const it = BY_CODE.get(row.current_code);
      if (it) {
        curIdx = idx;
        q = { index: idx + 1, total: seq.length, code: it.code, kind: it.kind, text: it.text };
      }
    }
  }
  if (!q) {
    q = nextQuestion(new Set(answeredMap.keys()), row.seed, row.order_mode);
    if (q) curIdx = q.index - 1;
  }

  if (!q) {
    const [evRows] = await conn.query('SELECT event_type, severity FROM proctor_events WHERE assessment_id = ?', [assessmentId]);
    const result = scoreAssessment(answeredRows, evRows, { proctorMode: row.proctor_mode });
    result.validity.revisionsCount = Number(row.revision_count) || 0;
    const summary = summarizeEvents(evRows);
    await conn.query(
      `UPDATE assessments
       SET status = 'completed', completed_at = NOW(), last_seen_at = NOW(), current_code = NULL, current_shown_at = NULL,
           token_enc = NULL, answered_count = ?, tab_switches = ?, proctor_score = ?, validity_status = ?, result_json = ?
       WHERE id = ?`,
      [result.totalNeoAnswered, summary.tabSwitches, summary.score, result.validity.status, JSON.stringify(result), assessmentId]
    );
    await syncCoupleCompletion(conn, row.couple_id);
    return { done: true, id: row.id };
  }

  if (row.current_code !== q.code || !row.current_shown_at) {
    await conn.query('UPDATE assessments SET current_code = ?, current_shown_at = NOW(3), last_seen_at = NOW() WHERE id = ?', [q.code, assessmentId]);
  } else {
    await conn.query('UPDATE assessments SET last_seen_at = NOW() WHERE id = ?', [assessmentId]);
  }

  const prevRow = answeredMap.get(q.code);
  const isReviewing = Boolean(prevRow);
  const percent = Math.min(99, Math.round((answeredRows.length / TOTAL_WITH_ATTENTION) * 100));
  return {
    done: false,
    state: {
      q,
      curIdx,
      canGoBack: curIdx > 0,
      prevChoice: prevRow ? Number(prevRow.choice) : null,
      isReviewing,
      allAnswered: answeredRows.length >= seq.length,
      answeredCount: answeredRows.length,
      total: TOTAL_WITH_ATTENTION,
      percent,
      milestone: computeMilestone(answeredRows.length, isReviewing),
      proctorMode: row.proctor_mode,
      revisionCount: Number(row.revision_count) || 0,
    },
  };
}

router.get('/:token/exam', async (req, res, next) => {
  try {
    const a = await getByToken(req.params.token);
    if (!a) return showMessage(res, 'لینک نامعتبر است', 'این لینک معتبر نیست.', false, 404);
    if (a.status === 'completed') return res.redirect(`/t/${req.params.token}`);
    if (a.status !== 'in_progress') return res.redirect(`/t/${req.params.token}`);
    if (isExpired(a)) {
      await db.query("UPDATE assessments SET status = 'expired' WHERE id = ? AND status = 'in_progress'", [a.id]);
      return res.redirect(`/t/${req.params.token}`);
    }
    const dev = deviceHashOf(req);
    if (a.device_hash && (!dev || a.device_hash !== dev)) {
      return showMessage(res, 'دستگاه غیرمجاز', 'این آزمون روی دستگاه دیگری آغاز شده است یا کوکی‌های مرورگر پاک شده‌اند. لطفاً با کلینیک تماس بگیرید.', false, 403);
    }

    const out = await db.tx((conn) => buildExamState(conn, a.id));

    if (out.done) {
      await audit(req, 'assessment.complete', { actorId: null, target: `assessment:${out.id}` });
      return res.redirect(`/t/${req.params.token}`);
    }
    if (out.redirect) return res.redirect(`/t/${req.params.token}`);

    const st = out.state;
    res.render('client/exam', {
      title: `سؤال ${st.q.index} از ${st.total}`,
      token: req.params.token,
      q: st.q,
      likert: LIKERT,
      percent: st.percent,
      answeredCount: st.answeredCount,
      canGoBack: st.canGoBack,
      prevChoice: st.prevChoice,
      isReviewing: st.isReviewing,
      allAnswered: st.allAnswered,
      milestone: st.milestone,
      proctorMode: st.proctorMode,
      examMode: true,
      error: req.query.err ? 'پاسخ ثبت نشد؛ لطفاً دوباره یکی از گزینه‌ها را انتخاب کنید.' : null,
    });
  } catch (err) { next(err); }
});

// بازگشت به سؤال قبلی در ترتیب قطعی آزمون بدون حذف پاسخ‌های ثبت‌شده (پشتیبانی JSON + fallback فرم)
router.post('/:token/prev', async (req, res, next) => {
  try {
    const jsonMode = wantsJson(req);
    const a0 = await getByToken(req.params.token);
    if (!a0 || a0.status !== 'in_progress') {
      if (jsonMode) return res.status(410).json({ ok: false, redirect: `/t/${req.params.token}` });
      return res.redirect(`/t/${req.params.token}`);
    }
    if (isExpired(a0)) {
      await db.query("UPDATE assessments SET status = 'expired' WHERE id = ? AND status = 'in_progress'", [a0.id]);
      if (jsonMode) return res.status(410).json({ ok: false, redirect: `/t/${req.params.token}` });
      return res.redirect(`/t/${req.params.token}`);
    }
    const dev = deviceHashOf(req);
    if (a0.device_hash && (!dev || a0.device_hash !== dev)) {
      if (jsonMode) return res.status(403).json({ ok: false, redirect: `/t/${req.params.token}` });
      return showMessage(res, 'دستگاه غیرمجاز', 'این آزمون روی دستگاه دیگری در حال اجراست.', false, 403);
    }

    const out = await db.tx(async (conn) => {
      const [[row]] = await conn.query('SELECT * FROM assessments WHERE id = ? FOR UPDATE', [a0.id]);
      if (row.status !== 'in_progress') return { redirect: true };
      const seq = buildSequence(row.seed, row.order_mode);
      let idx = row.current_code ? seq.indexOf(row.current_code) : -1;
      if (idx < 0) {
        const [answeredRows] = await conn.query('SELECT item_code FROM responses WHERE assessment_id = ?', [a0.id]);
        const nq = nextQuestion(new Set(answeredRows.map((r) => r.item_code)), row.seed, row.order_mode);
        idx = nq ? nq.index - 1 : seq.length;
      }
      if (idx > 0) {
        const prevCode = seq[idx - 1];
        await conn.query(
          'UPDATE assessments SET current_code = ?, current_shown_at = NOW(3), last_seen_at = NOW() WHERE id = ?',
          [prevCode, a0.id]
        );
      }
      return jsonMode ? buildExamState(conn, a0.id) : { ok: true };
    });

    if (jsonMode) {
      if (out.redirect) return res.json({ ok: false, redirect: `/t/${req.params.token}` });
      if (out.done) {
        await audit(req, 'assessment.complete', { actorId: null, target: `assessment:${out.id}` });
        return res.json({ ok: true, done: true, redirect: `/t/${req.params.token}` });
      }
      return res.json({ ok: true, done: false, state: out.state });
    }

    res.redirect(`/t/${req.params.token}/exam`);
  } catch (err) { next(err); }
});

router.post('/:token/answer', async (req, res, next) => {
  try {
    const jsonMode = wantsJson(req);
    const a0 = await getByToken(req.params.token);
    if (!a0 || a0.status !== 'in_progress') {
      if (jsonMode) return res.status(410).json({ ok: false, redirect: `/t/${req.params.token}` });
      return res.redirect(`/t/${req.params.token}`);
    }
    if (isExpired(a0)) {
      await db.query("UPDATE assessments SET status = 'expired' WHERE id = ? AND status = 'in_progress'", [a0.id]);
      if (jsonMode) return res.status(410).json({ ok: false, redirect: `/t/${req.params.token}` });
      return res.redirect(`/t/${req.params.token}`);
    }
    const dev = deviceHashOf(req);
    if (a0.device_hash && (!dev || a0.device_hash !== dev)) {
      if (jsonMode) return res.status(403).json({ ok: false, redirect: `/t/${req.params.token}` });
      return showMessage(res, 'دستگاه غیرمجاز', 'این آزمون روی دستگاه دیگری در حال اجراست.', false, 403);
    }

    const code = String(req.body.code || '').trim().slice(0, 20);
    const choice = Number(req.body.choice);
    const item = BY_CODE.get(code);
    if (!item || !Number.isInteger(choice) || choice < 0 || choice > 4) {
      if (jsonMode) return res.status(400).json({ ok: false, error: 'پاسخ نامعتبر است؛ لطفاً یکی از گزینه‌ها را انتخاب کنید.' });
      return res.redirect(`/t/${req.params.token}/exam?err=1`);
    }

    const out = await db.tx(async (conn) => {
      const [[row]] = await conn.query('SELECT * FROM assessments WHERE id = ? FOR UPDATE', [a0.id]);
      if (row.status !== 'in_progress') return { accepted: false, redirect: true };
      if (row.current_code !== code || !row.current_shown_at) {
        if (!jsonMode) return { accepted: false };
        const synced = await buildExamState(conn, a0.id);
        return { accepted: false, ...synced };
      }
      const seq = buildSequence(row.seed, row.order_mode);
      const curIdx = seq.indexOf(code);
      if (curIdx < 0) return { accepted: false };

      const rtMs = Math.max(0, Math.min(3600000, Date.now() - new Date(row.current_shown_at).getTime()));
      const [[existing]] = await conn.query(
        'SELECT id, choice FROM responses WHERE assessment_id = ? AND item_code = ?',
        [a0.id, code]
      );

      let nextNeoCount = Number(row.answered_count) || 0;
      let nextRevCount = Number(row.revision_count) || 0;

      if (existing) {
        const changed = Number(existing.choice) !== choice;
        await conn.query(
          'UPDATE responses SET choice = ?, answered_at = NOW(3), rt_ms = ? WHERE id = ?',
          [choice, rtMs, existing.id]
        );
        if (changed) {
          nextRevCount += 1;
          await conn.query(
            "INSERT INTO proctor_events (assessment_id, event_type, severity, item_code, detail) VALUES (?, 'answer_revised', 'info', ?, ?)",
            [a0.id, code, `${existing.choice}->${choice}`]
          );
        }
      } else {
        const [[cnt]] = await conn.query('SELECT COUNT(*) AS n FROM responses WHERE assessment_id = ?', [a0.id]);
        await conn.query(
          'INSERT INTO responses (assessment_id, seq, item_code, item_kind, choice, shown_at, answered_at, rt_ms) VALUES (?, ?, ?, ?, ?, ?, NOW(3), ?)',
          [a0.id, Number(cnt.n) + 1, code, item.kind, choice, row.current_shown_at, rtMs]
        );
        if (rtMs < 600 && item.kind === 'neo') {
          await conn.query(
            "INSERT INTO proctor_events (assessment_id, event_type, severity, item_code, detail) VALUES (?, 'rapid_answer', 'warn', ?, ?)",
            [a0.id, code, `${rtMs}ms`]
          );
        }
        if (item.kind === 'neo') nextNeoCount += 1;
      }

      const [ansNow] = await conn.query('SELECT item_code FROM responses WHERE assessment_id = ?', [a0.id]);
      const ansSet = new Set(ansNow.map((r) => r.item_code));
      let nextCode = null;
      if (existing && curIdx + 1 < seq.length) {
        nextCode = seq[curIdx + 1];
      } else {
        const nq = nextQuestion(ansSet, row.seed, row.order_mode);
        nextCode = nq ? nq.code : null;
      }

      await conn.query(
        'UPDATE assessments SET current_code = ?, current_shown_at = IF(? IS NULL, NULL, NOW(3)), answered_count = ?, revision_count = ?, last_seen_at = NOW() WHERE id = ?',
        [nextCode, nextCode, nextNeoCount, nextRevCount, a0.id]
      );

      if (!jsonMode) return { accepted: true };
      const next = await buildExamState(conn, a0.id);
      return { accepted: true, ...next };
    });

    if (jsonMode) {
      if (out.redirect) return res.json({ ok: false, redirect: `/t/${req.params.token}` });
      if (out.done) {
        await audit(req, 'assessment.complete', { actorId: null, target: `assessment:${out.id}` });
        return res.json({ ok: true, done: true, redirect: `/t/${req.params.token}` });
      }
      if (!out.accepted) {
        return res.json({ ok: false, error: 'سؤال به‌روزرسانی شد؛ لطفاً دوباره پاسخ دهید.', state: out.state || null });
      }
      return res.json({ ok: true, done: false, state: out.state });
    }

    res.redirect(`/t/${req.params.token}/exam${out.accepted ? '' : '?err=1'}`);
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') return res.redirect(`/t/${req.params.token}/exam`);
    next(err);
  }
});

router.post('/:token/event', async (req, res) => {
  try {
    const a = await getByToken(req.params.token);
    if (!a || a.status !== 'in_progress') return res.status(204).end();
    const dev = deviceHashOf(req);
    if (a.device_hash && (!dev || a.device_hash !== dev)) return res.status(204).end();
    const classified = classifyEvent(req.body && req.body.type);
    if (!classified) return res.status(204).end();
    const detail = String((req.body && req.body.detail) || '').slice(0, 200) || null;
    await db.query(
      'INSERT INTO proctor_events (assessment_id, event_type, severity, item_code, detail) VALUES (?, ?, ?, ?, ?)',
      [a.id, classified.type, classified.severity, a.current_code || null, detail]
    );
    const evRows = await db.query('SELECT event_type, severity FROM proctor_events WHERE assessment_id = ?', [a.id]);
    const summary = summarizeEvents(evRows);
    await db.query('UPDATE assessments SET tab_switches = ?, proctor_score = ? WHERE id = ?', [summary.tabSwitches, summary.score, a.id]);
  } catch (_) { /* silent beacon */ }
  res.status(204).end();
});

module.exports = router;
