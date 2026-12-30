'use strict';
const express = require('express');
const db = require('../db');
const { checkCsrf, hashPassword, passwordError } = require('../security');
const { flash } = require('../middleware-utils');
const { audit } = require('../audit');
const { pageOf, pageCount } = require('../paginate');

const router = express.Router();
router.use((req, res, next) => {
  if (!req.user) return res.redirect('/login');
  if (req.user.role !== 'superadmin') {
    return res.status(403).render('error', { title: 'دسترسی ندارید', message: 'فقط مدیر کل به این بخش دسترسی دارد.' });
  }
  next();
});

const toInt = (v, def = 0) => {
  const n = parseInt(v, 10);
  return Number.isFinite(n) ? n : def;
};

router.get('/', async (req, res, next) => {
  try {
    const centers = await db.query(`
      SELECT c.*, p.name AS package_name, p.max_assessments,
        (SELECT COUNT(*) FROM users u WHERE u.center_id = c.id) AS users_count,
        (SELECT COUNT(*) FROM assessments a WHERE a.center_id = c.id AND a.status = 'completed') AS completed_count,
        (SELECT COUNT(*) FROM assessments a WHERE a.center_id = c.id AND a.status IN ('pending','in_progress')) AS open_count
      FROM centers c LEFT JOIN packages p ON p.id = c.package_id
      ORDER BY c.id DESC`);
    const packages = await db.query('SELECT * FROM packages ORDER BY id DESC');
    const totals = await db.one(`SELECT
        (SELECT COUNT(*) FROM assessments WHERE status = 'completed') AS completed,
        (SELECT COUNT(*) FROM assessments WHERE status IN ('pending','in_progress')) AS open_count,
        (SELECT COUNT(*) FROM patients) AS patients`);
    res.render('admin', { title: 'داشبورد مدیر کل', centers, packages, totals });
  } catch (e) { next(e); }
});

router.get('/packages', async (req, res, next) => {
  try {
    const packages = await db.query(`SELECT p.*, (SELECT COUNT(*) FROM centers c WHERE c.package_id = p.id) AS centers_count
      FROM packages p ORDER BY p.id DESC`);
    res.render('admin-packages', { title: 'بسته‌ها', packages });
  } catch (e) { next(e); }
});

router.post('/packages', checkCsrf, async (req, res, next) => {
  try {
    const name = String(req.body.name || '').trim().slice(0, 120);
    const max = toInt(req.body.max_assessments);
    const days = toInt(req.body.duration_days, 365);
    const price = toInt(req.body.price, 0);
    if (!name || max < 1 || max > 100000 || days < 1 || days > 3650) {
      flash(req, 'error', 'نام بسته، سقف مراجعه (۱ تا ۱۰۰٬۰۰۰) و مدت (۱ تا ۳۶۵۰ روز) را درست وارد کنید.');
      return res.redirect('/admin/packages');
    }
    const r = await db.query('INSERT INTO packages (name, max_assessments, duration_days, price) VALUES (?, ?, ?, ?)', [name, max, days, price]);
    await audit(req, 'package.create', { target: `package:${r.insertId}` });
    flash(req, 'ok', 'بسته جدید ثبت شد.');
    res.redirect('/admin/packages');
  } catch (e) { next(e); }
});

router.post('/centers', checkCsrf, async (req, res, next) => {
  try {
    const b = req.body;
    const email = String(b.ownerEmail || '').trim().toLowerCase();
    const pkg = await db.one('SELECT * FROM packages WHERE id = ?', [toInt(b.package_id)]);
    const pwErr = passwordError(b.ownerPass);
    if (!String(b.name || '').trim() || !pkg || !email || pwErr) {
      flash(req, 'error', pwErr || 'نام مرکز، بسته، ایمیل مالک و رمز مالک الزامی است.');
      return res.redirect('/admin');
    }
    if (await db.one('SELECT id FROM users WHERE email = ?', [email])) {
      flash(req, 'error', 'این ایمیل قبلاً ثبت شده است.');
      return res.redirect('/admin');
    }
    const conn = await db.getPool().getConnection();
    try {
      await conn.beginTransaction();
      const [r] = await conn.query(
        'INSERT INTO centers (name, phone, address, package_id, package_expires_at) VALUES (?, ?, ?, ?, DATE_ADD(NOW(), INTERVAL ? DAY))',
        [String(b.name).trim().slice(0, 160), b.phone || null, b.address || null, pkg.id, pkg.duration_days]);
      await conn.query("INSERT INTO users (center_id, role, name, email, password_hash) VALUES (?, 'owner', ?, ?, ?)",
        [r.insertId, String(b.ownerName || b.name).trim().slice(0, 120), email, hashPassword(b.ownerPass)]);
      await conn.commit();
    } catch (e) {
      await conn.rollback();
      throw e;
    } finally {
      conn.release();
    }
    await audit(req, 'center.create', { target: `owner:${email}` });
    flash(req, 'ok', 'مرکز ایجاد و بسته فعال شد.');
    res.redirect('/admin');
  } catch (e) { next(e); }
});

// خرید/تمدید بسته: سهمیه مصرفی صفر و اعتبار از امروز
router.post('/centers/:id/package', checkCsrf, async (req, res, next) => {
  try {
    const pkg = await db.one('SELECT * FROM packages WHERE id = ?', [toInt(req.body.package_id)]);
    if (!pkg) {
      flash(req, 'error', 'بسته نامعتبر است.');
      return res.redirect('/admin');
    }
    await db.query(
      'UPDATE centers SET package_id = ?, package_expires_at = DATE_ADD(NOW(), INTERVAL ? DAY), used_assessments = 0 WHERE id = ?',
      [pkg.id, pkg.duration_days, toInt(req.params.id)]);
    await audit(req, 'center.package', { target: `center:${toInt(req.params.id)}`, meta: { package: pkg.id } });
    flash(req, 'ok', 'بسته مرکز فعال یا تمدید شد و سهمیه از نو شروع شد.');
    res.redirect('/admin');
  } catch (e) { next(e); }
});

router.post('/centers/:id/status', checkCsrf, async (req, res, next) => {
  try {
    const id = toInt(req.params.id);
    const c = await db.one('SELECT status FROM centers WHERE id = ?', [id]);
    if (!c) return res.redirect('/admin');
    const to = c.status === 'active' ? 'suspended' : 'active';
    await db.query('UPDATE centers SET status = ? WHERE id = ?', [to, id]);
    await audit(req, 'center.status', { target: `center:${id}`, meta: { to } });
    flash(req, 'ok', to === 'active' ? 'مرکز فعال شد.' : 'مرکز تعلیق شد؛ دسترسی کاربران آن قطع است.');
    res.redirect('/admin');
  } catch (e) { next(e); }
});

// بازیابی دسترسی: تغییر رمز مالک مرکز توسط مدیر کل
router.post('/centers/:id/owner-password', checkCsrf, async (req, res, next) => {
  try {
    const pwErr = passwordError(req.body.password);
    if (pwErr) {
      flash(req, 'error', pwErr);
      return res.redirect('/admin');
    }
    const r = await db.query("UPDATE users SET password_hash = ? WHERE center_id = ? AND role = 'owner'",
      [hashPassword(req.body.password), toInt(req.params.id)]);
    if (r.affectedRows) await audit(req, 'center.owner_password', { target: `center:${toInt(req.params.id)}` });
    flash(req, r.affectedRows ? 'ok' : 'error', r.affectedRows ? 'رمز مالک مرکز تغییر کرد.' : 'مالک این مرکز پیدا نشد.');
    res.redirect('/admin');
  } catch (e) { next(e); }
});

router.get('/audit', async (req, res, next) => {
  try {
    const { page, perPage, offset } = pageOf(req.query, 50);
    const total = Number((await db.one('SELECT COUNT(*) AS n FROM audit_logs')).n) || 0;
    const rows = await db.query(`SELECT l.id, l.action, l.target, l.meta, l.ip, l.created_at, u.name AS actor_name, c.name AS center_name
      FROM audit_logs l LEFT JOIN users u ON u.id = l.actor_id LEFT JOIN centers c ON c.id = l.center_id
      ORDER BY l.id DESC LIMIT ? OFFSET ?`, [perPage, offset]);
    res.render('audit', { title: 'گزارش فعالیت سیستم', rows, scope: 'admin', pager: { page, pages: pageCount(total, perPage), total } });
  } catch (e) { next(e); }
});

module.exports = router;
