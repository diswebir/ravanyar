/**
 * center.js — پنل مرکز (جداسازی کامل داده‌ها بر اساس center_id کاربر)
 *  - داشبورد مرکز و وضعیت بسته/سقف
 *  - بیماران: ثبت، ویرایش (در سقف بسته)
 *  - آزمون جدید: فقط آزمون‌های بسته فعال + بیمار همین مرکز
 *  - جلسات: کد QR، لغو جلسات در انتظار
 */
'use strict';

const express = require('express');
const crypto = require('crypto');
const QRCode = require('qrcode');
const { body, validationResult } = require('express-validator');

const { query, queryOne, withTransaction } = require('../db/pool');
const { requireCenterStaff } = require('../middleware/auth');
const packages = require('../services/packages');

const router = express.Router();
router.use(requireCenterStaff);

const GENDERS = ['male', 'female'];

const cid = (req) => Number(req.session.user.center_id);
const nullable = (v) => (v === undefined || v === null || String(v).trim() === '' ? null : String(v).trim());

function fail(res, e) {
  console.error('[center]', e);
  return res.status(500).render('error', { title: 'خطا', message: 'خطای داخلی سرور.' });
}

/* ================= داشبورد ================= */

router.get('/', async (req, res) => {
  try {
    const centerId = cid(req);
    const [patients, active, reports, pkg, recent, usage] = await Promise.all([
      queryOne(`SELECT COUNT(*) c FROM patients WHERE center_id = ?`, [centerId]),
      queryOne(`SELECT COUNT(*) c FROM exam_sessions WHERE center_id = ? AND status IN ('pending','in_progress')`, [centerId]),
      queryOne(`SELECT COUNT(*) c FROM reports WHERE center_id = ?`, [centerId]),
      packages.getActivePackage(centerId),
      query(
        `SELECT s.id, s.status, s.created_at, p.full_name, t.title AS test_title
           FROM exam_sessions s
           LEFT JOIN patients p ON p.id = s.patient_id
           LEFT JOIN tests t ON t.id = s.test_id
          WHERE s.center_id = ? ORDER BY s.id DESC LIMIT 8`,
        [centerId]
      ),
      packages.getQuotaUsage(centerId, await packages.getActivePackage(centerId)),
    ]);
    res.render('center/dashboard', {
      title: 'داشبورد مرکز',
      stats: { patients: patients.c, active: active.c, reports: reports.c },
      pkg,
      usage,
      recent,
    });
  } catch (e) { fail(res, e); }
});

/* ================= بیماران ================= */

const patientRules = [
  body('full_name').trim().isLength({ min: 2, max: 150 }).withMessage('نام بیمار الزامی است (حداقل ۲ حرف).'),
  body('national_code').optional({ values: 'falsy' }).trim().matches(/^\d{8,12}$/).withMessage('کد ملی باید ۸ تا ۱۲ رقم باشد.'),
  body('phone').optional({ values: 'falsy' }).trim().matches(/^09\d{9}$/).withMessage('شماره موبایل باید با 09 شروع و ۱۱ رقم باشد.'),
  body('birth_year').optional({ values: 'falsy' }).isInt({ min: 1250, max: 1500 }).withMessage('سال تولد نامعتبر است (شمسی).'),
  body('gender').optional({ values: 'falsy' }).isIn(GENDERS).withMessage('جنسیت نامعتبر است.'),
];

function patientPayload(b) {
  return {
    full_name: String(b.full_name || '').trim(),
    national_code: nullable(b.national_code),
    phone: nullable(b.phone),
    birth_year: nullable(b.birth_year) ? Number(b.birth_year) : null,
    gender: GENDERS.includes(b.gender) ? b.gender : null,
    notes: nullable(b.notes),
  };
}

async function renderPatients(res, req, error, editing) {
  const centerId = cid(req);
  const [patients, pkg] = await Promise.all([
    query(
      `SELECT p.*, (SELECT COUNT(*) FROM exam_sessions s WHERE s.patient_id = p.id) AS session_count
         FROM patients p WHERE p.center_id = ? ORDER BY p.id DESC`,
      [centerId]
    ),
    packages.getActivePackage(centerId),
  ]);
  const usage = await packages.getQuotaUsage(centerId, pkg);
  res.render('center/patients', {
    title: 'بیماران', patients, pkg, usage, error, editing: editing || null,
    values: {}, ok: req.query.saved ? 'اطلاعات با موفقیت ذخیره شد.' : null,
  });
}

router.get('/patients', async (req, res) => {
  try {
    const editId = Number(req.query.edit) || null;
    if (!editId) return await renderPatients(res, req, null, null);
    const row = await queryOne(`SELECT * FROM patients WHERE id = ? AND center_id = ?`, [editId, cid(req)]);
    if (!row) return res.status(404).render('error', { title: 'یافت نشد', message: 'بیمار مورد نظر در مرکز شما وجود ندارد.' });
    return await renderPatientsWithValues(res, req, null, editId, row);
  } catch (e) { fail(res, e); }
});

router.post('/patients', patientRules, async (req, res) => {
  const errors = validationResult(req);
  const centerId = cid(req);
  try {
    if (!errors.isEmpty()) return renderPatientsWithValues(res, req, errors.array()[0].msg, null);
    const pkg = await packages.getActivePackage(centerId);
    if (!pkg) return renderPatientsWithValues(res, req, 'مرکز شما بسته فعال ندارد. با مدیر سیستم تماس بگیرید.', null);
    const usage = await packages.getQuotaUsage(centerId, pkg);
    if (usage.left <= 0) {
      return renderPatientsWithValues(res, req, `سقف ${usage.quota} بیمار بسته فعال تکمیل شده است.`, null);
    }
    const p = patientPayload(req.body);
    await query(
      `INSERT INTO patients (center_id, full_name, national_code, phone, birth_year, gender, notes, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, NOW())`,
      [centerId, p.full_name, p.national_code, p.phone, p.birth_year, p.gender, p.notes]
    );
    return res.redirect('/center/patients?saved=1');
  } catch (e) {
    if (e.code === 'ER_DUP_ENTRY') return renderPatientsWithValues(res, req, 'بیماری با این کد ملی در این مرکز ثبت شده است.', null);
    return fail(res, e);
  }
});

async function renderPatientsWithValues(res, req, error, editing, prefill) {
  const centerId = cid(req);
  const [patients, pkg] = await Promise.all([
    query(
      `SELECT p.*, (SELECT COUNT(*) FROM exam_sessions s WHERE s.patient_id = p.id) AS session_count
         FROM patients p WHERE p.center_id = ? ORDER BY p.id DESC`,
      [centerId]
    ),
    packages.getActivePackage(centerId),
  ]);
  const usage = await packages.getQuotaUsage(centerId, pkg);
  return res.render('center/patients', {
    title: 'بیماران', patients, pkg, usage, error, editing,
    values: prefill || req.body || {}, ok: null,
  });
}

/** ویرایش بیمار (فقط بیماران همان مرکز) */
router.post('/patients/:id', patientRules, async (req, res) => {
  const centerId = cid(req);
  const id = Number(req.params.id);
  const errors = validationResult(req);
  try {
    const owned = await queryOne(`SELECT id FROM patients WHERE id = ? AND center_id = ?`, [id, centerId]);
    if (!owned) return res.status(404).render('error', { title: 'یافت نشد', message: 'بیمار مورد نظر در مرکز شما وجود ندارد.' });
    if (!errors.isEmpty()) return renderPatientsWithValues(res, req, errors.array()[0].msg, id);
    const p = patientPayload(req.body);
    await query(
      `UPDATE patients SET full_name = ?, national_code = ?, phone = ?, birth_year = ?, gender = ?, notes = ?
        WHERE id = ? AND center_id = ?`,
      [p.full_name, p.national_code, p.phone, p.birth_year, p.gender, p.notes, id, centerId]
    );
    return res.redirect('/center/patients?saved=1');
  } catch (e) {
    if (e.code === 'ER_DUP_ENTRY') return renderPatientsWithValues(res, req, 'کد ملی وارد شده متعلق به بیمار دیگری در این مرکز است.', id);
    return fail(res, e);
  }
});

/* ================= درخواست آزمون ================= */

async function renderNewExam(res, req, error, values) {
  const centerId = cid(req);
  const [patients, tests, pkg] = await Promise.all([
    query(`SELECT id, full_name FROM patients WHERE center_id = ? ORDER BY full_name`, [centerId]),
    packages.getCoveredTests(centerId),
    packages.getActivePackage(centerId),
  ]);
  return res.render('center/new-exam', {
    title: 'درخواست آزمون جدید', patients, tests, pkg, error, values: values || {},
  });
}

router.get('/new-exam', async (req, res) => {
  try { await renderNewExam(res, req, null, {}); } catch (e) { fail(res, e); }
});

router.post(
  '/new-exam',
  [
    body('patient_id').isInt({ min: 1 }).withMessage('بیمار را انتخاب کنید.'),
    body('test_id').isInt({ min: 1 }).withMessage('آزمون را انتخاب کنید.'),
  ],
  async (req, res) => {
    const centerId = cid(req);
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) return renderNewExam(res, req, errors.array()[0].msg, req.body);

      const patient = await queryOne(`SELECT id FROM patients WHERE id = ? AND center_id = ?`, [req.body.patient_id, centerId]);
      if (!patient) return renderNewExam(res, req, 'بیمار انتخاب‌شده متعلق به مرکز شما نیست.', req.body);

      const covered = (await packages.getCoveredTests(centerId)).find((t) => t.id === Number(req.body.test_id));
      if (!covered) return renderNewExam(res, req, 'این آزمون در بسته فعال مرکز شما قرار ندارد.', req.body);

      const token = crypto.randomBytes(24).toString('base64url');
      const r = await query(
        `INSERT INTO exam_sessions (center_id, patient_id, test_id, token, status, created_by, created_at)
         VALUES (?, ?, ?, ?, 'pending', ?, NOW())`,
        [centerId, patient.id, covered.id, token, req.session.user.id]
      );
      return res.redirect(`/center/exams?created=${r.insertId}`);
    } catch (e) { return fail(res, e); }
  }
);

/* ================= جلسات و QR ================= */

router.get('/exams', async (req, res) => {
  try {
    const centerId = cid(req);
    const sessions = await query(
      `SELECT s.id, s.status, s.token, s.flag_count, s.created_at, s.completed_at,
              p.full_name AS patient_name, t.title AS test_title, r.id AS report_id
         FROM exam_sessions s
         LEFT JOIN patients p ON p.id = s.patient_id
         LEFT JOIN tests t ON t.id = s.test_id
         LEFT JOIN reports r ON r.session_id = s.id
        WHERE s.center_id = ?
        ORDER BY s.id DESC LIMIT 100`,
      [centerId]
    );
    const base = `${req.protocol}://${req.get('host')}`;
    for (const s of sessions) {
      if (s.status === 'pending' && s.token) {
        s.exam_url = `${base}/exam/${s.token}`;
        try {
          s.qr = await QRCode.toDataURL(s.exam_url, { width: 200, margin: 1, errorCorrectionLevel: 'M' });
        } catch (_) { s.qr = null; }
      }
    }
    const createdId = Number(req.query.created) || null;
    res.render('center/exams', { title: 'جلسات آزمون', sessions, createdId });
  } catch (e) { fail(res, e); }
});

router.post('/exams/:id/cancel', async (req, res) => {
  try {
    await query(
      `UPDATE exam_sessions SET status = 'cancelled' WHERE id = ? AND center_id = ? AND status = 'pending'`,
      [req.params.id, cid(req)]
    );
  } catch (e) { console.error(e); }
  res.redirect('/center/exams');
});

module.exports = router;
