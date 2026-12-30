/**
 * center.js — پنل مرکز (منزوی‌سازی کامل داده‌ها بر اساس center_id)
 * - داشبورد مرکز
 * - مدیریت بیماران
 * - ثبت درخواست آزمون + تولید QR (توکن یک‌بارمصرف)
 * - مشاهده نتایج بیماران همان مرکز
 */
'use strict';

const express = require('express');
const crypto = require('crypto');
const QRCode = require('qrcode');
const { body, validationResult } = require('express-validator');

const { query, queryOne, withTransaction } = require('../db/pool');
const { requireCenterStaff, injectCenterScope } = require('../middleware/auth');

const router = express.Router();
router.use(requireCenterStaff, injectCenterScope);

function centerId(req) {
  return Number(req.session.user.center_id);
}

/** توکن QR یک‌بارمصرف */
function makeToken() {
  return crypto.randomBytes(24).toString('base64url');
}

/* ================= داشبورد ================= */

router.get('/', async (req, res) => {
  const cid = centerId(req);
  try {
    const [patients, activeSessions, doneReports, pkg] = await Promise.all([
      query(`SELECT COUNT(*) c FROM patients WHERE center_id = ?`, [cid]),
      query(`SELECT COUNT(*) c FROM exam_sessions WHERE center_id = ? AND status IN ('pending','in_progress')`, [cid]),
      query(`SELECT COUNT(*) c FROM reports r JOIN exam_sessions s ON s.id = r.session_id WHERE s.center_id = ?`, [cid]),
      query(
        `SELECT p.name, cp.max_patients_override, cp.expires_at
         FROM center_packages cp JOIN packages p ON p.id = cp.package_id
         WHERE cp.center_id = ? AND cp.is_active = 1 AND (cp.expires_at IS NULL OR cp.expires_at > NOW())
         ORDER BY cp.id DESC LIMIT 1`,
        [cid]
      ),
    ]);
    const recent = await query(
      `SELECT s.id, s.status, s.token, s.created_at, p.full_name
       FROM exam_sessions s LEFT JOIN patients p ON p.id = s.patient_id
       WHERE s.center_id = ? ORDER BY s.id DESC LIMIT 8`,
      [cid]
    );
    res.render('center/dashboard', {
      title: 'داشبورد مرکز',
      stats: { patients: patients[0].c, active: activeSessions[0].c, reports: doneReports[0].c },
      package: pkg[0] || null,
      recent,
      user: req.session.user,
    });
  } catch (e) {
    console.error(e);
    res.status(500).render('error', { title: 'خطا', message: 'خطای داخلی سرور.' });
  }
});

/* ================= بیماران ================= */

router.get('/patients', async (req, res) => {
  const cid = centerId(req);
  try {
    const patients = await query(
      `SELECT p.*, (SELECT COUNT(*) FROM exam_sessions s WHERE s.patient_id = p.id) AS session_count
       FROM patients p WHERE p.center_id = ? ORDER BY p.id DESC`,
      [cid]
    );
    res.render('center/patients', { title: 'بیماران', patients, user: req.session.user, error: null });
  } catch (e) {
    console.error(e);
    res.status(500).render('error', { title: 'خطا', message: 'خطای داخلی سرور.' });
  }
});

router.post(
  '/patients',
  [
    body('full_name').trim().isLength({ min: 2 }).withMessage('نام بیمار الزامی است.'),
    body('national_code').optional({ values: 'falsy' }).trim().matches(/^\d{5,12}$/).withMessage('کد ملی نامعتبر است.'),
    body('phone').optional({ values: 'falsy' }).trim().matches(/^09\d{9}$/).withMessage('شماره موبایل نامعتبر است.'),
  ],
  async (req, res) => {
    const cid = centerId(req);
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      const patients = await query(`SELECT * FROM patients WHERE center_id = ? ORDER BY id DESC`, [cid]);
      return res.render('center/patients', { title: 'بیماران', patients, user: req.session.user, error: errors.array()[0].msg });
    }
    try {
      const { full_name, national_code, phone, birth_year, gender, notes } = req.body;
      await query(
        `INSERT INTO patients (center_id, full_name, national_code, phone, birth_year, gender, notes, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, NOW())`,
        [cid, full_name, national_code || null, phone || null, birth_year || null, gender || null, notes || null]
      );
      res.redirect('/center/patients');
    } catch (e) {
      if (e.code === 'ER_DUP_ENTRY') {
        const patients = await query(`SELECT * FROM patients WHERE center_id = ? ORDER BY id DESC`, [cid]);
        return res.render('center/patients', { title: 'بیماران', patients, user: req.session.user, error: 'بیماری با این کد ملی قبلاً ثبت شده.' });
      }
      console.error(e);
      res.status(500).render('error', { title: 'خطا', message: 'خطا در ثبت بیمار.' });
    }
  }
);

/* ============ درخواست آزمون + QR ============ */

router.get('/new-exam', async (req, res) => {
  const cid = centerId(req);
  try {
    const patients = await query(`SELECT id, full_name FROM patients WHERE center_id = ? ORDER BY full_name`, [cid]);
    // آزمون‌های فعال در بسته‌های فعال مرکز
    const tests = await query(
      `SELECT DISTINCT t.id, t.title
       FROM tests t
       JOIN packages p ON JSON_CONTAINS(p.test_ids, JSON_ARRAY(t.id))
       JOIN center_packages cp ON cp.package_id = p.id
       WHERE cp.center_id = ? AND cp.is_active = 1
         AND (cp.expires_at IS NULL OR cp.expires_at > NOW())
         AND t.is_active = 1`,
      [cid]
    );
    // بررسی سقف بیمار فعال
    const quota = await queryOne(
      `SELECT COALESCE(cp.max_patients_override, p.max_patients) AS quota
       FROM center_packages cp JOIN packages p ON p.id = cp.package_id
       WHERE cp.center_id = ? AND cp.is_active = 1 AND (cp.expires_at IS NULL OR cp.expires_at > NOW())
       ORDER BY cp.id DESC LIMIT 1`,
      [cid]
    );
    const used = await queryOne(`SELECT COUNT(*) c FROM patients WHERE center_id = ?`, [cid]);
    const quotaLeft = quota ? Number(quota.quota) - Number(used.c) : 0;
    res.render('center/new-exam', {
      title: 'درخواست آزمون جدید',
      patients, tests,
      quotaLeft,
      user: req.session.user,
      error: null,
    });
  } catch (e) {
    console.error(e);
    res.status(500).render('error', { title: 'خطا', message: 'خطای داخلی سرور.' });
  }
});

router.post(
  '/new-exam',
  [
    body('patient_id').isInt({ min: 1 }).withMessage('بیمار را انتخاب کنید.'),
    body('test_id').isInt({ min: 1 }).withMessage('آزمون را انتخاب کنید.'),
  ],
  async (req, res) => {
    const cid = centerId(req);
    const errors = validationResult(req);
    if (errors.isEmpty()) {
      try {
        // مالکیت بیمار
        const patient = await queryOne(`SELECT * FROM patients WHERE id = ? AND center_id = ?`, [req.body.patient_id, cid]);
        if (!patient) return res.status(403).render('error', { title: 'دسترسی غیرمجاز', message: 'این بیمار متعلق به مرکز شما نیست.' });

        // پوشش آزمون توسط بسته فعال
        const covered = await queryOne(
          `SELECT t.id FROM tests t
           JOIN packages p ON JSON_CONTAINS(p.test_ids, JSON_ARRAY(t.id))
           JOIN center_packages cp ON cp.package_id = p.id
           WHERE cp.center_id = ? AND cp.is_active = 1
             AND (cp.expires_at IS NULL OR cp.expires_at > NOW())
             AND t.is_active = 1 AND t.id = ?`,
          [cid, req.body.test_id]
        );
        if (!covered) return res.status(403).render('error', { title: 'دسترسی غیرمجاز', message: 'این آزمون در بسته فعال مرکز شما پوشش داده نشده است.' });

        const token = makeToken();
        await query(
          `INSERT INTO exam_sessions (center_id, patient_id, test_id, token, status, created_by, created_at)
           VALUES (?, ?, ?, ?, 'pending', ?, NOW())`,
          [cid, patient.id, covered.id, token, req.session.user.id]
        );
        return res.redirect('/center/exams?created=1');
      } catch (e) {
        console.error(e);
        return res.status(500).render('error', { title: 'خطا', message: 'خطا در ایجاد جلسه آزمون.' });
      }
    }
    // بازگشت با خطا
    const patients = await query(`SELECT id, full_name FROM patients WHERE center_id = ? ORDER BY full_name`, [cid]);
    const tests = await query(`SELECT id, title FROM tests WHERE is_active = 1`);
    res.render('center/new-exam', {
      title: 'درخواست آزمون جدید', patients, tests, quotaLeft: 999,
      user: req.session.user, error: errors.array()[0].msg,
    });
  }
);

/* ============ فهرست جلسات آزمون + QR ============ */

router.get('/exams', async (req, res) => {
  const cid = centerId(req);
  try {
    const sessions = await query(
      `SELECT s.id, s.status, s.token, s.flag_count, s.created_at,
              p.full_name AS patient_name, t.title AS test_title,
              r.id AS report_id
       FROM exam_sessions s
       LEFT JOIN patients p ON p.id = s.patient_id
       LEFT JOIN tests t ON t.id = s.test_id
       LEFT JOIN reports r ON r.session_id = s.id
       WHERE s.center_id = ? ORDER BY s.id DESC LIMIT 100`,
      [cid]
    );
    // تولید QR برای جلسات در انتظار
    const withQr = await Promise.all(
      sessions.map(async (s) => {
        if (s.status === 'pending' && s.token) {
          const url = `${req.protocol}://${req.get('host')}/exam/${s.token}`;
          try {
            s.qr = await QRCode.toDataURL(url, { width: 220, margin: 1 });
          } catch (_) { s.qr = null; }
          s.exam_url = url;
        }
        return s;
      })
    );
    res.render('center/exams', {
      title: 'جلسات آزمون',
      sessions: withQr,
      created: req.query.created === '1',
      user: req.session.user,
    });
  } catch (e) {
    console.error(e);
    res.status(500).render('error', { title: 'خطا', message: 'خطای داخلی سرور.' });
  }
});

/** انصراف/لغو جلسه در انتظار */
router.post('/exams/:id/cancel', async (req, res) => {
  const cid = centerId(req);
  try {
    await query(
      `UPDATE exam_sessions SET status = 'cancelled' WHERE id = ? AND center_id = ? AND status = 'pending'`,
      [req.params.id, cid]
    );
  } catch (e) { console.error(e); }
  res.redirect('/center/exams');
});

module.exports = router;
