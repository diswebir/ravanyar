/**
 * admin.js — پنل ابرمدیر سیستم
 * - مدیریت مراکز (ایجاد/فعال/غیرفعال)
 * - مدیریت بسته‌ها (ایجاد/ویرایش)
 * - تخصیص دستی بسته به مرکز (بدون درگاه پرداخت — تصمیم MVP)
 * - مدیریت کاربران مراکز
 * - داشبورد آماری سراسری
 */
'use strict';

const express = require('express');
const bcrypt = require('bcryptjs');
const { body, validationResult } = require('express-validator');

const { query, queryOne, withTransaction } = require('../db/pool');
const { requireSuperAdmin, injectCenterScope } = require('../middleware/auth');

const router = express.Router();
router.use(requireSuperAdmin, injectCenterScope);

/** داشبورد */
router.get('/', async (req, res) => {
  try {
    const [centers, packages, patients, sessions, reports] = await Promise.all([
      query(`SELECT COUNT(*) c FROM centers`),
      query(`SELECT COUNT(*) c FROM packages WHERE is_active = 1`),
      query(`SELECT COUNT(*) c FROM patients`),
      query(`SELECT COUNT(*) c FROM exam_sessions`),
      query(`SELECT COUNT(*) c FROM reports`),
    ]);
    const recent = await query(
      `SELECT s.id, s.status, s.created_at, p.full_name AS patient_name, c.name AS center_name
       FROM exam_sessions s
       LEFT JOIN patients p ON p.id = s.patient_id
       LEFT JOIN centers c ON c.id = s.center_id
       ORDER BY s.id DESC LIMIT 10`
    );
    res.render('admin/dashboard', {
      title: 'داشبورد ابرمدیر',
      stats: {
        centers: centers[0].c,
        packages: packages[0].c,
        patients: patients[0].c,
        sessions: sessions[0].c,
        reports: reports[0].c,
      },
      recent,
      user: req.session.user,
    });
  } catch (e) {
    console.error(e);
    res.status(500).render('error', { title: 'خطا', message: 'خطای داخلی سرور.' });
  }
});

/* ================= مراکز ================= */

router.get('/centers', async (req, res) => {
  try {
    const centers = await query(
      `SELECT c.*, u.name AS admin_name,
        (SELECT COUNT(*) FROM patients p WHERE p.center_id = c.id) AS patient_count,
        (SELECT COUNT(*) FROM center_packages cp WHERE cp.center_id = c.id AND (cp.expires_at IS NULL OR cp.expires_at > NOW())) AS active_packages
       FROM centers c
       LEFT JOIN users u ON u.center_id = c.id AND u.role = 'center_admin'
       ORDER BY c.id DESC`
    );
    res.render('admin/centers', { title: 'مدیریت مراکز', centers, user: req.session.user, error: null });
  } catch (e) {
    console.error(e);
    res.status(500).render('error', { title: 'خطا', message: 'خطای داخلی سرور.' });
  }
});

router.post(
  '/centers',
  [
    body('name').trim().isLength({ min: 2 }).withMessage('نام مرکز الزامی است.'),
    body('email').optional({ values: 'falsy' }).isEmail().withMessage('ایمیل نامعتبر است.'),
  ],
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      const centers = await query(`SELECT * FROM centers ORDER BY id DESC`);
      return res.render('admin/centers', { title: 'مدیریت مراکز', centers, user: req.session.user, error: errors.array()[0].msg });
    }
    try {
      const { name, phone, address, email, admin_name, admin_password } = req.body;
      await withTransaction(async (conn) => {
        const [r] = await conn.query(
          `INSERT INTO centers (name, phone, address, is_active, created_at) VALUES (?, ?, ?, 1, NOW())`,
          [name, phone || null, address || null]
        );
        const centerId = r.insertId;
        // ساخت کاربر ادمین مرکز در صورت ورود اطلاعات
        if (email && admin_password && admin_password.length >= 6) {
          const hash = await bcrypt.hash(admin_password, 10);
          await conn.query(
            `INSERT INTO users (name, email, password_hash, role, center_id, is_active, created_at)
             VALUES (?, ?, ?, 'center_admin', ?, 1, NOW())`,
            [admin_name || name, email.toLowerCase(), hash, centerId]
          );
        }
      });
      res.redirect('/admin/centers');
    } catch (e) {
      if (e.code === 'ER_DUP_ENTRY') {
        const centers = await query(`SELECT * FROM centers ORDER BY id DESC`);
        return res.render('admin/centers', { title: 'مدیریت مراکز', centers, user: req.session.user, error: 'ایمیل ادمین قبلاً ثبت شده است.' });
      }
      console.error(e);
      res.status(500).render('error', { title: 'خطا', message: 'خطا در ایجاد مرکز.' });
    }
  }
);

router.post('/centers/:id/toggle', async (req, res) => {
  try {
    await query(`UPDATE centers SET is_active = 1 - is_active WHERE id = ?`, [req.params.id]);
  } catch (e) { console.error(e); }
  res.redirect('/admin/centers');
});

/* ================= بسته‌ها ================= */

router.get('/packages', async (req, res) => {
  try {
    const packages = await query(
      `SELECT p.*,
        (SELECT COUNT(*) FROM center_packages cp WHERE cp.package_id = p.id) AS assigned_count
       FROM packages p ORDER BY p.id`
    );
    const tests = await query(`SELECT id, title FROM tests WHERE is_active = 1`);
    // عنوان آزمون‌های هر بسته (سازگار با MySQL 5.7 — بدون JSON_ARRAYAGG)
    const titlesById = {};
    tests.forEach((t) => { titlesById[t.id] = t.title; });
    packages.forEach((p) => {
      let ids = [];
      try { ids = p.test_ids ? JSON.parse(p.test_ids) : []; } catch (_) {}
      p.test_titles = ids.map((id) => titlesById[id]).filter(Boolean).join('، ') || null;
    });
    res.render('admin/packages', { title: 'مدیریت بسته‌ها', packages, tests, user: req.session.user, error: null });
  } catch (e) {
    console.error(e);
    res.status(500).render('error', { title: 'خطا', message: 'خطای داخلی سرور.' });
  }
});

router.post(
  '/packages',
  [
    body('name').trim().isLength({ min: 2 }).withMessage('نام بسته الزامی است.'),
    body('max_patients').isInt({ min: 1 }).withMessage('سقف بیمار باید عدد مثبت باشد.'),
  ],
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      const packages = await query(`SELECT * FROM packages ORDER BY id`);
      const tests = await query(`SELECT id, title FROM tests WHERE is_active = 1`);
      return res.render('admin/packages', { title: 'مدیریت بسته‌ها', packages, tests, user: req.session.user, error: errors.array()[0].msg });
    }
    try {
      const { name, description, max_patients, duration_days, test_ids } = req.body;
      const tids = Array.isArray(test_ids) ? test_ids : (test_ids ? [test_ids] : []);
      await query(
        `INSERT INTO packages (name, description, test_ids, max_patients, duration_days, price, is_active, created_at)
         VALUES (?, ?, ?, ?, ?, 0, 1, NOW())`,
        [name, description || null, JSON.stringify(tids.map(Number)), Number(max_patients), Number(duration_days) || 365]
      );
      res.redirect('/admin/packages');
    } catch (e) {
      console.error(e);
      res.status(500).render('error', { title: 'خطا', message: 'خطا در ایجاد بسته.' });
    }
  }
);

router.post('/packages/:id/toggle', async (req, res) => {
  try {
    await query(`UPDATE packages SET is_active = 1 - is_active WHERE id = ?`, [req.params.id]);
  } catch (e) { console.error(e); }
  res.redirect('/admin/packages');
});

/* ============ تخصیص دستی بسته به مرکز ============ */

router.get('/assign', async (req, res) => {
  try {
    const [centers, packages, assignments] = await Promise.all([
      query(`SELECT id, name FROM centers WHERE is_active = 1 ORDER BY name`),
      query(`SELECT id, name, max_patients, duration_days FROM packages WHERE is_active = 1 ORDER BY name`),
      query(
        `SELECT cp.*, c.name AS center_name, p.name AS package_name
         FROM center_packages cp
         JOIN centers c ON c.id = cp.center_id
         JOIN packages p ON p.id = cp.package_id
         ORDER BY cp.id DESC LIMIT 50`
      ),
    ]);
    res.render('admin/assign', { title: 'تخصیص بسته به مرکز', centers, packages, assignments, user: req.session.user, error: null, ok: null });
  } catch (e) {
    console.error(e);
    res.status(500).render('error', { title: 'خطا', message: 'خطای داخلی سرور.' });
  }
});

router.post(
  '/assign',
  [
    body('center_id').isInt({ min: 1 }).withMessage('مرکز را انتخاب کنید.'),
    body('package_id').isInt({ min: 1 }).withMessage('بسته را انتخاب کنید.'),
  ],
  async (req, res) => {
    const errors = validationResult(req);
    const reload = async (error, ok) => {
      const [centers, packages, assignments] = await Promise.all([
        query(`SELECT id, name FROM centers WHERE is_active = 1 ORDER BY name`),
        query(`SELECT id, name, max_patients, duration_days FROM packages WHERE is_active = 1 ORDER BY name`),
        query(
          `SELECT cp.*, c.name AS center_name, p.name AS package_name
           FROM center_packages cp JOIN centers c ON c.id = cp.center_id JOIN packages p ON p.id = cp.package_id
           ORDER BY cp.id DESC LIMIT 50`
        ),
      ]);
      res.render('admin/assign', { title: 'تخصیص بسته به مرکز', centers, packages, assignments, user: req.session.user, error, ok });
    };
    if (!errors.isEmpty()) return reload(errors.array()[0].msg, null);
    try {
      const centerId = Number(req.body.center_id);
      const pkg = await queryOne(`SELECT * FROM packages WHERE id = ? AND is_active = 1`, [req.body.package_id]);
      if (!pkg) return reload('بسته یافت نشد.', null);
      const expires = new Date(Date.now() + (Number(pkg.duration_days) || 365) * 86400000);
      await query(
        `INSERT INTO center_packages (center_id, package_id, max_patients_override, granted_by, granted_at, expires_at, is_active, created_at)
         VALUES (?, ?, ?, ?, NOW(), ?, 1, NOW())`,
        [centerId, pkg.id, pkg.max_patients, req.session.user.id, expires]
      );
      return reload(null, `بسته «${pkg.name}» با موفقیت به مرکز تخصیص یافت.`);
    } catch (e) {
      console.error(e);
      return reload('خطا در تخصیص بسته.', null);
    }
  }
);

router.post('/assign/:id/revoke', async (req, res) => {
  try {
    await query(`UPDATE center_packages SET is_active = 0 WHERE id = ?`, [req.params.id]);
  } catch (e) { console.error(e); }
  res.redirect('/admin/assign');
});

/* ================= کاربران مراکز ================= */

router.get('/users', async (req, res) => {
  try {
    const users = await query(
      `SELECT u.id, u.name, u.email, u.role, u.is_active, c.name AS center_name, u.created_at
       FROM users u LEFT JOIN centers c ON c.id = u.center_id
       ORDER BY u.id DESC`
    );
    const centers = await query(`SELECT id, name FROM centers WHERE is_active = 1 ORDER BY name`);
    res.render('admin/users', { title: 'مدیریت کاربران', users, centers, user: req.session.user, error: null });
  } catch (e) {
    console.error(e);
    res.status(500).render('error', { title: 'خطا', message: 'خطای داخلی سرور.' });
  }
});

router.post(
  '/users',
  [
    body('name').trim().isLength({ min: 2 }).withMessage('نام الزامی است.'),
    body('email').isEmail().withMessage('ایمیل نامعتبر است.').normalizeEmail(),
    body('password').isLength({ min: 6 }).withMessage('رمز عبور حداقل ۶ کاراکتر.'),
    body('role').isIn(['super_admin', 'center_admin', 'center_staff']).withMessage('نقش نامعتبر.'),
  ],
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      const users = await query(`SELECT u.*, c.name AS center_name FROM users u LEFT JOIN centers c ON c.id = u.center_id ORDER BY u.id DESC`);
      const centers = await query(`SELECT id, name FROM centers WHERE is_active = 1 ORDER BY name`);
      return res.render('admin/users', { title: 'مدیریت کاربران', users, centers, user: req.session.user, error: errors.array()[0].msg });
    }
    try {
      const { name, email, password, role, center_id } = req.body;
      const hash = await bcrypt.hash(password, 10);
      await query(
        `INSERT INTO users (name, email, password_hash, role, center_id, is_active, created_at)
         VALUES (?, ?, ?, ?, ?, 1, NOW())`,
        [name, email, hash, role, role === 'super_admin' ? null : Number(center_id) || null]
      );
      res.redirect('/admin/users');
    } catch (e) {
      if (e.code === 'ER_DUP_ENTRY') {
        const users = await query(`SELECT u.*, c.name AS center_name FROM users u LEFT JOIN centers c ON c.id = u.center_id ORDER BY u.id DESC`);
        const centers = await query(`SELECT id, name FROM centers WHERE is_active = 1 ORDER BY name`);
        return res.render('admin/users', { title: 'مدیریت کاربران', users, centers, user: req.session.user, error: 'ایمیل تکراری است.' });
      }
      console.error(e);
      res.status(500).render('error', { title: 'خطا', message: 'خطا در ایجاد کاربر.' });
    }
  }
);

router.post('/users/:id/toggle', async (req, res) => {
  try {
    // جلوگیری از غیرفعال کردن خود
    if (Number(req.params.id) === req.session.user.id) return res.redirect('/admin/users');
    await query(`UPDATE users SET is_active = 1 - is_active WHERE id = ?`, [req.params.id]);
  } catch (e) { console.error(e); }
  res.redirect('/admin/users');
});

module.exports = router;
