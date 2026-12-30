'use strict';
const express = require('express');
const QRCode = require('qrcode');
const db = require('../db');
const config = require('../config');
const { checkCsrf, randomToken, hashPassword, passwordError } = require('../security');
const { packageStatus, tx, flash } = require('../middleware-utils');
const { computeResult } = require('../engine');
const { DOMAINS } = require('../items');
const { audit } = require('../audit');
const { pageOf, pageCount } = require('../paginate');
const { toCsv } = require('../csv');

const router = express.Router();

router.use((req, res, next) => {
  if (!req.user) return res.redirect('/login');
  if (req.user.role === 'superadmin') return res.redirect('/admin');
  next();
});

const cid = (req) => req.user.center_id; // همه کوئری‌های این مسیر با این مقدار محدود می‌شوند
const toInt = (v) => parseInt(v, 10) || 0;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// وضعیت مؤثر: آزمون منتظر ورودی که مهلتش گذشته، «منقضی» نمایش داده می‌شود
const EFF = "IF(a.status = 'pending' AND a.expires_at < NOW(), 'expired', a.status)";

function requireOwner(req, res, next) {
  if (req.user.role !== 'owner') {
    return res.status(403).render('error', { title: 'دسترسی ندارید', message: 'این بخش فقط برای مالک مرکز است.' });
  }
  next();
}

async function centerState(req) {
  const c = await db.one('SELECT * FROM centers WHERE id = ?', [cid(req)]);
  const pkg = c.package_id ? await db.one('SELECT * FROM packages WHERE id = ?', [c.package_id]) : null;
  return { center: c, pkg, status: packageStatus(c, pkg) };
}

// ساخت آزمون (و در صورت نیاز مراجعه جدید) در یک تراکنش؛ سهمیه قفل و مصرف می‌شود
async function createAssessment(req, patientId, newPatient) {
  const ttl = config.loadConfig().tokenTtlHours;
  return tx(async (conn) => {
    const [[c]] = await conn.query('SELECT * FROM centers WHERE id = ? FOR UPDATE', [cid(req)]);
    const [pkgRows] = await conn.query('SELECT * FROM packages WHERE id = ?', [c.package_id || 0]);
    const st = packageStatus(c, pkgRows[0]);
    if (!st.ok) return { error: st.reason };
    let pid = patientId;
    if (newPatient) {
      const [p] = await conn.query('INSERT INTO patients (center_id, full_name, phone) VALUES (?, ?, ?)',
        [cid(req), newPatient.name, newPatient.phone]);
      pid = p.insertId;
    } else {
      const [pr] = await conn.query('SELECT id FROM patients WHERE id = ? AND center_id = ?', [pid, cid(req)]);
      if (!pr.length) return { error: 'مراجعه‌کننده در مرکز شما یافت نشد.' };
    }
    const [a] = await conn.query(
      `INSERT INTO assessments (center_id, patient_id, created_by, test_code, token, seed, status, expires_at)
       VALUES (?, ?, ?, 'BIG5-LONG', ?, ?, 'pending', DATE_ADD(NOW(), INTERVAL ? HOUR))`,
      [cid(req), pid, req.user.id, randomToken(24), randomToken(16), ttl]);
    await conn.query('UPDATE centers SET used_assessments = used_assessments + 1 WHERE id = ?', [cid(req)]);
    return { id: a.insertId, patientId: pid };
  });
}

router.get('/', async (req, res, next) => {
  try {
    const { center, pkg, status } = await centerState(req);
    const q = String(req.query.q || '').trim().slice(0, 100);
    const like = `%${q.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
    const pg = pageOf(req.query, 25);
    const total = await db.one(`SELECT COUNT(*) AS n FROM patients p
      WHERE p.center_id = ? AND (? = '' OR p.full_name LIKE ? OR p.phone LIKE ?)`, [cid(req), q, like, like]);
    const patients = await db.query(`
      SELECT p.id, p.full_name, p.phone, p.created_at, a.id AS last_id, ${EFF} AS last_status, a.completed_at
      FROM patients p
      LEFT JOIN assessments a ON a.id = (SELECT MAX(a2.id) FROM assessments a2 WHERE a2.patient_id = p.id)
      WHERE p.center_id = ? AND (? = '' OR p.full_name LIKE ? OR p.phone LIKE ?)
      ORDER BY p.id DESC LIMIT ? OFFSET ?`, [cid(req), q, like, like, pg.perPage, pg.offset]);
    const stats = await db.one(`SELECT
        SUM(a.status = 'completed') AS completed,
        SUM(a.status IN ('pending','in_progress') AND a.expires_at >= NOW()) AS open_now
      FROM assessments a WHERE a.center_id = ?`, [cid(req)]);
    const totalN = Number(total.n) || 0;
    res.render('center', {
      title: 'داشبورد مرکز', center, pkg, status, patients, q,
      pager: { page: pg.page, pages: pageCount(totalN, pg.perPage), total: totalN },
      stats: { completed: Number(stats.completed) || 0, open: Number(stats.open_now) || 0 },
    });
  } catch (e) { next(e); }
});

router.post('/patients', checkCsrf, async (req, res, next) => {
  try {
    const { status } = await centerState(req);
    if (!status.ok) {
      flash(req, 'error', status.reason);
      return res.redirect('/center');
    }
    const name = String(req.body.full_name || '').trim().slice(0, 160);
    const phone = String(req.body.phone || '').trim().slice(0, 40) || null;
    if (name.length < 2) {
      flash(req, 'error', 'نام مراجعه‌کننده را وارد کنید.');
      return res.redirect('/center');
    }
    const r = await createAssessment(req, null, { name, phone });
    if (r.error) {
      flash(req, 'error', r.error);
      return res.redirect('/center');
    }
    await audit(req, 'patient.create', { target: `patient:${r.patientId}` });
    await audit(req, 'assessment.create', { target: `assessment:${r.id}` });
    flash(req, 'ok', 'آزمون ساخته شد. QR را به مراجعه‌کننده نشان دهید.');
    res.redirect(`/center/assessments/${r.id}`);
  } catch (e) { next(e); }
});

async function loadPatient(req) {
  return db.one('SELECT * FROM patients WHERE id = ? AND center_id = ?', [toInt(req.params.id), cid(req)]);
}

router.get('/patients/:id', async (req, res, next) => {
  try {
    const p = await loadPatient(req);
    if (!p) return res.status(404).render('error', { title: 'یافت نشد', message: 'این مراجعه‌کننده در مرکز شما وجود ندارد.' });
    const assessments = await db.query(`SELECT a.id, a.status AS raw_status, ${EFF} AS status, a.validity, a.created_at, a.completed_at
      FROM assessments a WHERE a.patient_id = ? AND a.center_id = ? ORDER BY a.id DESC`, [p.id, cid(req)]);
    const { status } = await centerState(req);
    res.render('center-patient', { title: p.full_name, p, assessments, status });
  } catch (e) { next(e); }
});

router.post('/patients/:id/assessments', checkCsrf, async (req, res, next) => {
  try {
    const p = await loadPatient(req);
    if (!p) return res.status(404).render('error', { title: 'یافت نشد', message: 'این مراجعه‌کننده در مرکز شما وجود ندارد.' });
    const r = await createAssessment(req, p.id, null);
    if (r.error) {
      flash(req, 'error', r.error);
      return res.redirect(`/center/patients/${p.id}`);
    }
    await audit(req, 'assessment.create', { target: `assessment:${r.id}` });
    flash(req, 'ok', 'آزمون جدید برای این مراجعه ساخته شد.');
    res.redirect(`/center/assessments/${r.id}`);
  } catch (e) { next(e); }
});

// حذف مراجعه و همه‌ی داده‌های او (حق دسترسی/حذف داده‌ی شخصی). فقط مالک.
router.post('/patients/:id/delete', requireOwner, checkCsrf, async (req, res, next) => {
  try {
    const p = await loadPatient(req);
    if (!p) return res.redirect('/center');
    const r = await db.query('DELETE FROM patients WHERE id = ? AND center_id = ?', [p.id, cid(req)]);
    if (r.affectedRows) await audit(req, 'patient.delete', { target: `patient:${p.id}` });
    flash(req, r.affectedRows ? 'ok' : 'error', r.affectedRows ? 'مراجعه و داده‌های آزمون او حذف شد.' : 'حذف انجام نشد.');
    res.redirect('/center');
  } catch (e) { next(e); }
});

async function loadAssessment(req) {
  // ایزولاسیون: آزمونی فقط وقتی برگردانده می‌شود که متعلق به مرکز کاربر باشد
  return db.one(`SELECT a.*, ${EFF} AS eff_status, p.full_name, p.phone, p.birth_year, p.gender
    FROM assessments a JOIN patients p ON p.id = a.patient_id AND p.center_id = a.center_id
    WHERE a.id = ? AND a.center_id = ?`, [toInt(req.params.id), cid(req)]);
}

function baseUrl(req) {
  return config.loadConfig().baseUrl || `${req.protocol}://${req.get('host')}`;
}

router.get('/assessments/:id', async (req, res, next) => {
  try {
    const a = await loadAssessment(req);
    if (!a) return res.status(404).render('error', { title: 'یافت نشد', message: 'این آزمون در مرکز شما وجود ندارد.' });
    const count = await db.one('SELECT COUNT(*) AS n FROM responses WHERE assessment_id = ?', [a.id]);
    const link = `${baseUrl(req)}/t/${a.token}`;
    const qr = await QRCode.toDataURL(link, { margin: 1, width: 300, errorCorrectionLevel: 'M' });
    const result = a.status === 'completed' && a.result_json ? JSON.parse(a.result_json) : null;
    res.render('assessment', { title: 'جزئیات آزمون', a, link, qr, result, answered: Number(count.n), domains: DOMAINS });
  } catch (e) { next(e); }
});

router.get('/assessments/:id/print', async (req, res, next) => {
  try {
    const a = await loadAssessment(req);
    if (!a || a.status !== 'completed' || !a.result_json) {
      return res.status(404).render('error', { title: 'گزارش آماده نیست', message: 'گزارش فقط بعد از تکمیل آزمون در دسترس است.' });
    }
    res.render('report', { title: 'گزارش آزمون', a, result: JSON.parse(a.result_json) });
  } catch (e) { next(e); }
});

// ساخت QR جدید: فقط برای آزمونی که هنوز شروع نشده؛ لینک قبلی باطل می‌شود
router.post('/assessments/:id/regenerate', checkCsrf, async (req, res, next) => {
  try {
    const a = await loadAssessment(req);
    if (!a || a.status !== 'pending') {
      flash(req, 'error', 'فقط آزمونِ شروع‌نشده قابل بازتولید QR است.');
      return res.redirect(`/center/assessments/${toInt(req.params.id)}`);
    }
    await db.query('UPDATE assessments SET token = ?, expires_at = DATE_ADD(NOW(), INTERVAL ? HOUR) WHERE id = ? AND center_id = ?',
      [randomToken(24), config.loadConfig().tokenTtlHours, a.id, cid(req)]);
    await audit(req, 'assessment.regenerate', { target: `assessment:${a.id}` });
    flash(req, 'ok', 'QR جدید ساخته شد؛ لینک قبلی دیگر معتبر نیست.');
    res.redirect(`/center/assessments/${a.id}`);
  } catch (e) { next(e); }
});

// لغو آزمون منتظر ورود و بازگرداندن سهمیه به بسته
router.post('/assessments/:id/cancel', checkCsrf, async (req, res, next) => {
  try {
    const a = await loadAssessment(req);
    if (!a) return res.redirect('/center');
    const cancelled = await tx(async (conn) => {
      const [r] = await conn.query(
        "UPDATE assessments SET status = 'expired', validity = 'cancelled', expires_at = NOW() WHERE id = ? AND center_id = ? AND status = 'pending'",
        [a.id, cid(req)]);
      if (r.affectedRows) {
        await conn.query('UPDATE centers SET used_assessments = GREATEST(used_assessments - 1, 0) WHERE id = ?', [cid(req)]);
      }
      return r.affectedRows === 1;
    });
    if (cancelled) await audit(req, 'assessment.cancel', { target: `assessment:${a.id}` });
    flash(req, cancelled ? 'ok' : 'error', cancelled ? 'آزمون لغو شد و سهمیه به بسته برگشت.' : 'فقط آزمونِ شروع‌نشده قابل لغو است.');
    res.redirect(`/center/assessments/${a.id}`);
  } catch (e) { next(e); }
});

// خروجی CSV نتایج تکمیل‌شده (فقط مالک؛ حداکثر ۵٬۰۰۰ ردیف)
router.get('/export.csv', requireOwner, async (req, res, next) => {
  try {
    const rows = await db.query(`SELECT a.id, a.completed_at, a.validity, a.result_json, p.full_name, p.phone, p.birth_year, p.gender
      FROM assessments a JOIN patients p ON p.id = a.patient_id AND p.center_id = a.center_id
      WHERE a.center_id = ? AND a.status = 'completed' ORDER BY a.id DESC LIMIT 5000`, [cid(req)]);
    const codes = ['N', 'E', 'O', 'A', 'C'];
    const headers = ['شناسه آزمون', 'نام', 'تلفن', 'سال تولد', 'جنسیت', 'تاریخ تکمیل (UTC)', 'اعتبار پاسخ',
      ...codes.map((c) => `نمره T — ${DOMAINS[c]}`)];
    const body = rows.map((r) => {
      const res_ = r.result_json ? JSON.parse(r.result_json) : { domains: [] };
      const t = (code) => {
        const d = res_.domains.find((x) => x.code === code);
        return d && d.T !== null ? d.T : '';
      };
      return [r.id, r.full_name, r.phone || '', r.birth_year || '', r.gender || '',
        r.completed_at ? new Date(r.completed_at).toISOString() : '', r.validity || '',
        ...codes.map(t)];
    });
    const csv = toCsv(headers, body);
    await audit(req, 'export.csv', { meta: { rows: body.length } });
    const date = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="results-${date}.csv"`);
    res.send(`\uFEFF${csv}`); // BOM برای نمایش درست فارسی در Excel
  } catch (e) { next(e); }
});

router.get('/settings', requireOwner, async (req, res, next) => {
  try {
    const { center, pkg, status } = await centerState(req);
    res.render('center-settings', { title: 'تنظیمات مرکز', center, pkg, status });
  } catch (e) { next(e); }
});

router.post('/settings', requireOwner, checkCsrf, async (req, res, next) => {
  try {
    const name = String(req.body.name || '').trim().slice(0, 160);
    const phone = String(req.body.phone || '').trim().slice(0, 40) || null;
    const address = String(req.body.address || '').trim().slice(0, 255) || null;
    if (name.length < 2) {
      flash(req, 'error', 'نام مرکز را وارد کنید.');
      return res.redirect('/center/settings');
    }
    await db.query('UPDATE centers SET name = ?, phone = ?, address = ? WHERE id = ?', [name, phone, address, cid(req)]);
    await audit(req, 'center.update');
    flash(req, 'ok', 'مشخصات مرکز ذخیره شد.');
    res.redirect('/center/settings');
  } catch (e) { next(e); }
});

router.get('/audit', requireOwner, async (req, res, next) => {
  try {
    const rows = await db.query(`SELECT l.id, l.action, l.target, l.created_at, u.name AS actor_name
      FROM audit_logs l LEFT JOIN users u ON u.id = l.actor_id
      WHERE l.center_id = ? ORDER BY l.id DESC LIMIT 200`, [cid(req)]);
    res.render('audit', { title: 'گزارش فعالیت مرکز', rows, scope: 'center' });
  } catch (e) { next(e); }
});

router.get('/staff', requireOwner, async (req, res, next) => {
  try {
    const staff = await db.query("SELECT id, name, email, status, last_login_at FROM users WHERE center_id = ? AND role = 'secretary' ORDER BY id DESC", [cid(req)]);
    res.render('center-staff', { title: 'منشی‌ها', staff });
  } catch (e) { next(e); }
});

router.post('/staff', requireOwner, checkCsrf, async (req, res, next) => {
  try {
    const b = req.body;
    const email = String(b.email || '').trim().toLowerCase();
    const pwErr = passwordError(b.password);
    if (!String(b.name || '').trim() || !EMAIL_RE.test(email) || pwErr) {
      flash(req, 'error', pwErr || 'نام و ایمیل معتبر لازم است.');
      return res.redirect('/center/staff');
    }
    if (await db.one('SELECT id FROM users WHERE email = ?', [email])) {
      flash(req, 'error', 'این ایمیل قبلاً ثبت شده است.');
      return res.redirect('/center/staff');
    }
    const r = await db.query("INSERT INTO users (center_id, role, name, email, password_hash) VALUES (?, 'secretary', ?, ?, ?)",
      [cid(req), String(b.name).trim().slice(0, 120), email, hashPassword(b.password)]);
    await audit(req, 'staff.create', { target: `user:${r.insertId}` });
    flash(req, 'ok', 'حساب منشی ساخته شد.');
    res.redirect('/center/staff');
  } catch (e) { next(e); }
});

router.post('/staff/:id/status', requireOwner, checkCsrf, async (req, res, next) => {
  try {
    const r = await db.query("UPDATE users SET status = IF(status = 'active', 'disabled', 'active') WHERE id = ? AND center_id = ? AND role = 'secretary'",
      [toInt(req.params.id), cid(req)]);
    if (r.affectedRows) await audit(req, 'staff.status', { target: `user:${toInt(req.params.id)}` });
    flash(req, 'ok', 'وضعیت منشی تغییر کرد.');
    res.redirect('/center/staff');
  } catch (e) { next(e); }
});

router.post('/staff/:id/password', requireOwner, checkCsrf, async (req, res, next) => {
  try {
    const pwErr = passwordError(req.body.password);
    if (pwErr) {
      flash(req, 'error', pwErr);
      return res.redirect('/center/staff');
    }
    const r = await db.query("UPDATE users SET password_hash = ? WHERE id = ? AND center_id = ? AND role = 'secretary'",
      [hashPassword(req.body.password), toInt(req.params.id), cid(req)]);
    if (r.affectedRows) await audit(req, 'staff.password', { target: `user:${toInt(req.params.id)}` });
    flash(req, r.affectedRows ? 'ok' : 'error', r.affectedRows ? 'رمز منشی تغییر کرد.' : 'منشی یافت نشد.');
    res.redirect('/center/staff');
  } catch (e) { next(e); }
});

module.exports = router;
