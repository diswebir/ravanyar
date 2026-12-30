/**
 * admin.js — پنل ابرمدیر سیستم
 *  - داشبورد سراسری
 *  - مراکز: ایجاد (همراه با مدیر مرکز)، فعال/غیرفعال
 *  - بسته‌ها: ایجاد با آزمون‌های مشخص و سقف بیمار
 *  - تخصیص دستی بسته به مرکز (بدون درگاه پرداخت). هر مرکز یک بسته فعال دارد.
 *  - کاربران: ایجاد/فعال‌سازی (کاربر مرکز حتماً مرکز دارد)
 */
'use strict';

const express = require('express');
const bcrypt = require('bcryptjs');
const { body, validationResult } = require('express-validator');

const { query, queryOne, withTransaction } = require('../db/pool');
const { parseJsonCol } = require('../db/json');
const { requireSuperAdmin } = require('../middleware/auth');

const router = express.Router();
router.use(requireSuperAdmin);

const MIN_PASSWORD = 8;
const flashOk = (msg) => ({ type: 'ok', msg });
const flashErr = (msg) => ({ type: 'error', msg });

function fail(res, e) {
  console.error('[admin]', e);
  return res.status(500).render('error', { title: 'خطا', message: 'خطای داخلی سرور.' });
}

async function loadCenters() {
  return query(`SELECT id, name FROM centers WHERE is_active = 1 ORDER BY name`);
}

/* ================= داشبورد ================= */

router.get('/', async (req, res) => {
  try {
    const [centers, packages, patients, sessions, reports, recent] = await Promise.all([
      queryOne(`SELECT COUNT(*) c FROM centers WHERE is_active = 1`),
      queryOne(`SELECT COUNT(*) c FROM packages WHERE is_active = 1`),
      queryOne(`SELECT COUNT(*) c FROM patients`),
      queryOne(`SELECT COUNT(*) c FROM exam_sessions`),
      queryOne(`SELECT COUNT(*) c FROM reports`),
      query(
        `SELECT s.id, s.status, s.created_at, p.full_name AS patient_name, c.name AS center_name
           FROM exam_sessions s
           LEFT JOIN patients p ON p.id = s.patient_id
           LEFT JOIN centers c ON c.id = s.center_id
          ORDER BY s.id DESC LIMIT 10`
      ),
    ]);
    res.render('admin/dashboard', {
      title: 'داشبورد ابرمدیر',
      stats: {
        centers: centers.c, packages: packages.c, patients: patients.c,
        sessions: sessions.c, reports: reports.c,
      },
      recent,
    });
  } catch (e) { fail(res, e); }
});

/* ================= مراکز ================= */

router.get('/centers', async (req, res) => {
  try {
    const centers = await query(
      `SELECT c.*,
              (SELECT u.name FROM users u WHERE u.center_id = c.id AND u.role = 'center_admin' ORDER BY u.id LIMIT 1) AS admin_name,
              (SELECT u.email FROM users u WHERE u.center_id = c.id AND u.role = 'center_admin' ORDER BY u.id LIMIT 1) AS admin_email,
              (SELECT COUNT(*) FROM patients p WHERE p.center_id = c.id) AS patient_count,
              (SELECT p.name FROM center_packages cp JOIN packages p ON p.id = cp.package_id
                WHERE cp.center_id = c.id AND cp.is_active = 1 AND (cp.expires_at IS NULL OR cp.expires_at > NOW())
                ORDER BY cp.id DESC LIMIT 1) AS package_name
         FROM centers c ORDER BY c.id DESC`
    );
    res.render('admin/centers', { title: 'مدیریت مراکز', centers, error: null, ok: null, values: {} });
  } catch (e) { fail(res, e); }
});

router.post(
  '/centers',
  [
    body('name').trim().isLength({ min: 2, max: 150 }).withMessage('نام مرکز الزامی است (حداقل ۲ حرف).'),
    body('admin_email').optional({ values: 'falsy' }).trim().isEmail().withMessage('ایمیل مدیر مرکز نامعتبر است.'),
    body('admin_password').optional({ values: 'falsy' }).isLength({ min: MIN_PASSWORD }).withMessage(`رمز مدیر مرکز حداقل ${MIN_PASSWORD} کاراکتر باشد.`),
  ],
  async (req, res) => {
    const errors = validationResult(req);
    const b = req.body;
    const rerender = async (error) => {
      const centers = await query(`SELECT c.*, NULL AS admin_name, NULL AS admin_email, 0 AS patient_count, NULL AS package_name FROM centers c ORDER BY c.id DESC`);
      return res.render('admin/centers', { title: 'مدیریت مراکز', centers, error, ok: null, values: b });
    };
    if (!errors.isEmpty()) return rerender(errors.array()[0].msg);
    const hasAdmin = !!b.admin_email;
    if (hasAdmin && !b.admin_password) return rerender('برای ساخت مدیر مرکز، رمز عبور او را وارد کنید.');
    try {
      const hash = hasAdmin ? await bcrypt.hash(b.admin_password, 10) : null;
      await withTransaction(async (conn) => {
        const [r] = await conn.query(
          `INSERT INTO centers (name, phone, address, email, is_active, created_at) VALUES (?, ?, ?, ?, 1, NOW())`,
          [b.name.trim(), b.phone || null, b.address || null, b.email || null]
        );
        if (hasAdmin) {
          await conn.query(
            `INSERT INTO users (name, email, password_hash, role, center_id, is_active, created_at)
             VALUES (?, ?, ?, 'center_admin', ?, 1, NOW())`,
            [(b.admin_name || b.name).trim(), b.admin_email.trim().toLowerCase(), hash, r.insertId]
          );
        }
      });
      return res.redirect('/admin/centers?created=1');
    } catch (e) {
      if (e.code === 'ER_DUP_ENTRY') return rerender('ایمیل مدیر مرکز قبلاً ثبت شده است.');
      return fail(res, e);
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

async function loadPackages() {
  const packages = await query(
    `SELECT p.*,
            (SELECT COUNT(*) FROM center_packages cp WHERE cp.package_id = p.id AND cp.is_active = 1) AS active_assignments
       FROM packages p ORDER BY p.id`
  );
  const tests = await query(`SELECT id, title FROM tests WHERE is_active = 1 ORDER BY id`);
  const titles = new Map(tests.map((t) => [t.id, t.title]));
  for (const p of packages) {
    const ids = parseJsonCol(p.test_ids, []);
    p.test_titles = (Array.isArray(ids) ? ids : []).map((id) => titles.get(Number(id))).filter(Boolean).join('، ') || '—';
  }
  return { packages, tests };
}

router.get('/packages', async (req, res) => {
  try {
    const data = await loadPackages();
    res.render('admin/packages', { title: 'مدیریت بسته‌ها', error: null, ok: req.query.created ? 'بسته ایجاد شد.' : null, values: {}, ...data });
  } catch (e) { fail(res, e); }
});

router.post(
  '/packages',
  [
    body('name').trim().isLength({ min: 2, max: 120 }).withMessage('نام بسته الزامی است.'),
    body('max_patients').isInt({ min: 1, max: 100000 }).withMessage('سقف بیمار باید عدد مثبت باشد.'),
    body('duration_days').isInt({ min: 1, max: 3650 }).withMessage('مدت اعتبار باید بین ۱ تا ۳۶۵۰ روز باشد.'),
  ],
  async (req, res) => {
    const errors = validationResult(req);
    const rerender = async (error) => {
      const data = await loadPackages();
      return res.render('admin/packages', { title: 'مدیریت بسته‌ها', error, ok: null, values: req.body, ...data });
    };
    if (!errors.isEmpty()) return rerender(errors.array()[0].msg);
    const tids = [].concat(req.body.test_ids || []).map(Number).filter((n) => Number.isInteger(n) && n > 0);
    if (!tids.length) return rerender('حداقل یک آزمون را برای بسته انتخاب کنید.');
    try {
      await query(
        `INSERT INTO packages (name, description, test_ids, max_patients, duration_days, price, is_active, created_at)
         VALUES (?, ?, ?, ?, ?, 0, 1, NOW())`,
        [req.body.name.trim(), req.body.description || null, JSON.stringify(tids), Number(req.body.max_patients), Number(req.body.duration_days)]
      );
      return res.redirect('/admin/packages?created=1');
    } catch (e) {
      if (e.code === 'ER_DUP_ENTRY') return rerender('نام بسته تکراری است.');
      return fail(res, e);
    }
  }
);

router.post('/packages/:id/toggle', async (req, res) => {
  try {
    await query(`UPDATE packages SET is_active = 1 - is_active WHERE id = ?`, [req.params.id]);
  } catch (e) { console.error(e); }
  res.redirect('/admin/packages');
});

/* ================= تخصیص دستی بسته ================= */

async function loadAssignPage() {
  const [centers, packages, assignments] = await Promise.all([
    loadCenters(),
    query(`SELECT id, name, max_patients, duration_days FROM packages WHERE is_active = 1 ORDER BY name`),
    query(
      `SELECT cp.*, c.name AS center_name, p.name AS package_name,
              (SELECT COUNT(*) FROM patients pt WHERE pt.center_id = cp.center_id AND pt.created_at >= cp.granted_at) AS used
         FROM center_packages cp
         JOIN centers c ON c.id = cp.center_id
         JOIN packages p ON p.id = cp.package_id
        ORDER BY cp.id DESC LIMIT 100`
    ),
  ]);
  return { centers, packages, assignments };
}

router.get('/assign', async (req, res) => {
  try {
    const data = await loadAssignPage();
    res.render('admin/assign', { title: 'تخصیص بسته به مرکز', error: null, ok: null, ...data });
  } catch (e) { fail(res, e); }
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
      const data = await loadAssignPage();
      return res.render('admin/assign', { title: 'تخصیص بسته به مرکز', error, ok, ...data });
    };
    if (!errors.isEmpty()) return reload(errors.array()[0].msg, null);
    try {
      const centerId = Number(req.body.center_id);
      const pkg = await queryOne(`SELECT * FROM packages WHERE id = ? AND is_active = 1`, [req.body.package_id]);
      const center = await queryOne(`SELECT * FROM centers WHERE id = ? AND is_active = 1`, [centerId]);
      if (!pkg) return reload('بسته یافت نشد یا غیرفعال است.', null);
      if (!center) return reload('مرکز یافت نشد یا غیرفعال است.', null);
      await withTransaction(async (conn) => {
        // هر مرکز یک بسته فعال: بسته‌های قبلی غیرفعال می‌شوند (سوابق حفظ می‌شود)
        await conn.query(`UPDATE center_packages SET is_active = 0 WHERE center_id = ? AND is_active = 1`, [centerId]);
        await conn.query(
          `INSERT INTO center_packages (center_id, package_id, max_patients_override, granted_by, granted_at, expires_at, is_active, created_at)
           VALUES (?, ?, NULL, ?, NOW(), DATE_ADD(NOW(), INTERVAL ? DAY), 1, NOW())`,
          [centerId, pkg.id, req.session.user.id, Number(pkg.duration_days) || 365]
        );
      });
      return reload(null, `بسته «${pkg.name}» به مرکز «${center.name}» تخصیص یافت.`);
    } catch (e) {
      console.error('[assign]', e);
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

/* ================= کاربران ================= */

async function loadUsers() {
  return query(
    `SELECT u.id, u.name, u.email, u.role, u.is_active, u.created_at, c.name AS center_name
       FROM users u LEFT JOIN centers c ON c.id = u.center_id
      ORDER BY u.id DESC`
  );
}

router.get('/users', async (req, res) => {
  try {
    res.render('admin/users', {
      title: 'مدیریت کاربران', users: await loadUsers(), centers: await loadCenters(),
      error: null, ok: null, values: {}, created: !!req.query.created,
    });
  } catch (e) { fail(res, e); }
});

router.post(
  '/users',
  [
    body('name').trim().isLength({ min: 2, max: 100 }).withMessage('نام الزامی است.'),
    body('email').trim().isEmail().withMessage('ایمیل نامعتبر است.').normalizeEmail(),
    body('password').isLength({ min: MIN_PASSWORD }).withMessage(`رمز عبور حداقل ${MIN_PASSWORD} کاراکتر باشد.`),
    body('role').isIn(['super_admin', 'center_admin', 'center_staff']).withMessage('نقش نامعتبر است.'),
  ],
  async (req, res) => {
    const errors = validationResult(req);
    const rerender = async (error) => res.render('admin/users', {
      title: 'مدیریت کاربران', users: await loadUsers(), centers: await loadCenters(),
      error, ok: null, values: req.body,
    });
    if (!errors.isEmpty()) return rerender(errors.array()[0].msg);
    const { name, email, password, role } = req.body;
    const centerId = role === 'super_admin' ? null : Number(req.body.center_id) || null;
    if (role !== 'super_admin') {
      const c = centerId && (await queryOne(`SELECT id FROM centers WHERE id = ? AND is_active = 1`, [centerId]));
      if (!c) return rerender('برای نقش مرکز، یک مرکز فعال انتخاب کنید.');
    }
    try {
      const hash = await bcrypt.hash(password, 10);
      await query(
        `INSERT INTO users (name, email, password_hash, role, center_id, is_active, created_at)
         VALUES (?, ?, ?, ?, ?, 1, NOW())`,
        [name.trim(), email, hash, role, centerId]
      );
      return res.redirect('/admin/users?created=1');
    } catch (e) {
      if (e.code === 'ER_DUP_ENTRY') return rerender('این ایمیل قبلاً ثبت شده است.');
      return fail(res, e);
    }
  }
);

router.post('/users/:id/toggle', async (req, res) => {
  // جلوگیری از غیرفعال کردن حساب خود
  if (Number(req.params.id) === Number(req.session.user.id)) return res.redirect('/admin/users');
  try {
    await query(`UPDATE users SET is_active = 1 - is_active WHERE id = ?`, [req.params.id]);
  } catch (e) { console.error(e); }
  res.redirect('/admin/users');
});

module.exports = router;
