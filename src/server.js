'use strict';
const path = require('path');
const express = require('express');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const QRCode = require('qrcode');

const { loadEnv, config, isInstalled } = require('./config');
const db = require('./db');
const sec = require('./security');
const { randomToken, sha256 } = require('./crypto');
const billing = require('./services/billing');
const clinic = require('./services/clinic');
const testing = require('./services/testing');
const { runHealth } = require('./services/health');
const installer = require('./installer');
const E = require('./assessment/engine');

const PT_COOKIE = 'xs_pt';
const CONSENT_VERSION = '1.0';
const GENDERS = ['female', 'male', 'other', 'unspecified'];
const GENDER_FA = { female: 'زن', male: 'مرد', other: 'سایر', unspecified: 'ترجیح می‌دهم نگویم' };
const ROLE_FA = { super_admin: 'مدیر سامانه', center_owner: 'مدیر مرکز', secretary: 'منشی', clinician: 'روان‌شناس' };

loadEnv();

const app = express();
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.set('x-powered-by', false);
// The app always runs behind a reverse proxy on cPanel (Passenger/Apache).
app.set('trust proxy', 1);

app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'"],
      imgSrc: ["'self'", 'data:'],
      fontSrc: ["'self'"],
      connectSrc: ["'self'"],
      objectSrc: ["'none'"],
      baseUri: ["'self'"],
      frameAncestors: ["'none'"],
      formAction: ["'self'"],
      // Off: otherwise assets break on HTTP-only domains.
      upgradeInsecureRequests: null,
    },
  },
  crossOriginEmbedderPolicy: false,
}));
app.use(express.urlencoded({ extended: false, limit: '32kb' }));
app.use(express.json({ limit: '2kb' }));
app.use(cookieParser());
app.use('/static', express.static(path.join(__dirname, '..', 'public'), { maxAge: '1h' }));

const noStore = (req, res, next) => { res.set('Cache-Control', 'no-store'); next(); };

// Defaults so error pages render even before the user/CSRF middleware runs.
app.use((req, res, next) => {
  res.locals.siteName = config().siteName;
  res.locals.user = null;
  res.locals.csrf = '';
  res.locals.roleFa = ROLE_FA;
  res.locals.currentPath = req.path;
  res.locals.flash = req.query.msg ? String(req.query.msg).slice(0, 300) : null;
  res.locals.flashErr = req.query.err ? String(req.query.err).slice(0, 300) : null;
  next();
});

// ---------- Installer (reachable only until install.lock exists) ----------
app.use((req, res, next) => {
  if (isInstalled() || req.path.startsWith('/static') || req.path === '/install') return next();
  res.redirect('/install');
});

app.get('/install', (req, res) => {
  if (isInstalled()) return res.redirect('/login');
  installer.ensureInstallKey();
  res.render('install', { title: 'نصب سامانه', errors: [], form: { dbHost: 'localhost', dbPort: 3306 }, checks: installer.preflight() });
});

app.post('/install', async (req, res, next) => {
  try {
    if (isInstalled()) return res.redirect('/login');
    const form = installer.parseForm(req.body);
    const errors = installer.validate(form);
    const checks = installer.preflight();
    if (checks.some((c) => !c.ok)) errors.unshift('یک یا چند پیش‌نیاز برقرار نیست. جدول پیش‌نیازها را بررسی کنید.');
    const key = installer.ensureInstallKey();
    if (form.installKey && !installer.safeEqual(form.installKey, key)) errors.unshift('کلید نصب نادرست است. مقدار فایل storage/install-key.txt را وارد کنید.');
    if (errors.length) return res.status(400).render('install', { title: 'نصب سامانه', errors, form, checks });
    try {
      await installer.testConnection(form);
    } catch (e) {
      return res.status(400).render('install', { title: 'نصب سامانه', errors: [`اتصال به MySQL برقرار نشد (${e.code || e.message}). Host، نام دیتابیس، کاربر و رمز را بررسی کنید.`], form, checks });
    }
    try {
      await installer.runInstall(form);
    } catch (e) {
      console.error('[install]', e);
      return res.status(500).render('install', { title: 'نصب سامانه', errors: [`نصب کامل نشد: ${e.code || e.message}. اطلاعات را بررسی و دوباره تلاش کنید.`], form, checks });
    }
    res.render('install_done', { title: 'نصب انجام شد' });
  } catch (e) {
    next(e);
  }
});

app.use(sec.loadUser);
app.use(sec.csrf);
app.use(async (req, res, next) => {
  // Falls back to the configured name so pages still render if the database is briefly unavailable.
  try {
    const row = await db.one("SELECT `value` FROM settings WHERE `key` = 'site_name'");
    res.locals.siteName = (row && row.value) || config().siteName;
  } catch (_) {
    res.locals.siteName = config().siteName;
  }
  next();
});

const requireLogin = (req, res, next) => (req.user ? next() : res.redirect('/login'));

// ---------- Auth ----------
app.get('/', (req, res) => {
  if (!req.user) return res.redirect('/login');
  res.redirect(req.user.role === 'super_admin' ? '/admin' : '/c');
});

app.get('/login', (req, res) => {
  if (req.user) return res.redirect('/');
  res.render('login', { title: 'ورود', error: null, email: '' });
});

app.post('/login', sec.loginLimiter, async (req, res, next) => {
  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');
    const fail = (status = 401, error = 'ایمیل یا رمز عبور نادرست است.') =>
      res.status(status).render('login', { title: 'ورود', error, email });
    const u = await db.one('SELECT * FROM users WHERE email = ?', [email]);
    if (u && u.locked_until && new Date(u.locked_until) > new Date()) {
      return fail(423, 'حساب موقتاً قفل شده است. ۱۵ دقیقه بعد دوباره تلاش کنید.');
    }
    if (!u || !u.active) {
      // Spend the same time as a real check so account existence is not revealed.
      await sec.hashPassword(password).catch(() => {});
      return fail();
    }
    if (!(await sec.verifyPassword(password, u.password_hash))) {
      const n = u.failed_logins + 1;
      await db.query('UPDATE users SET failed_logins = ?, locked_until = ? WHERE id = ?',
        [n, n >= 8 ? new Date(Date.now() + 15 * 60e3) : null, u.id]);
      return fail();
    }
    await db.query('UPDATE users SET failed_logins = 0, locked_until = NULL, last_login_at = NOW() WHERE id = ?', [u.id]);
    await sec.createSession(res, u.id);
    await sec.audit(u.center_id, u.id, 'auth.login', null, req.ip);
    res.redirect(u.role === 'super_admin' ? '/admin' : '/c');
  } catch (e) { next(e); }
});

app.post('/logout', async (req, res, next) => {
  try {
    await sec.destroySession(req, res);
    res.redirect('/login');
  } catch (e) { next(e); }
});

app.get('/account/password', requireLogin, (req, res) => {
  res.render('account_password', { title: 'تغییر رمز عبور', error: null, ok: null });
});

app.post('/account/password', requireLogin, async (req, res, next) => {
  try {
    const cur = String(req.body.current || '');
    const pw = String(req.body.password || '');
    const again = String(req.body.password_again || '');
    const fail = (error) => res.status(400).render('account_password', { title: 'تغییر رمز عبور', error, ok: null });
    const u = await db.one('SELECT password_hash FROM users WHERE id = ?', [req.user.id]);
    if (!(await sec.verifyPassword(cur, u.password_hash))) return fail('رمز فعلی درست نیست.');
    if (!sec.validPassword(pw)) return fail(`رمز جدید باید حداقل ${sec.MIN_PASSWORD} کاراکتر باشد.`);
    if (pw !== again) return fail('تکرار رمز جدید با آن یکی نیست.');
    if (pw === cur) return fail('رمز جدید باید با رمز فعلی متفاوت باشد.');
    await db.query('UPDATE users SET password_hash = ? WHERE id = ?', [await sec.hashPassword(pw), req.user.id]);
    await sec.audit(req.user.center_id, req.user.id, 'auth.password_change', null, req.ip);
    res.render('account_password', { title: 'تغییر رمز عبور', error: null, ok: 'رمز عبور با موفقیت تغییر کرد.' });
  } catch (e) { next(e); }
});

// ---------- Super admin ----------
const admin = sec.requireRole('super_admin');

app.get('/admin', admin, async (req, res, next) => {
  try {
    const centers = await db.query(`SELECT c.*, s.id AS sub_id, p.name AS plan_name, s.ends_at, s.patients_used, s.patients_quota,
        (SELECT u.email FROM users u WHERE u.center_id = c.id AND u.role = 'center_owner' ORDER BY u.id LIMIT 1) AS owner_email
      FROM centers c LEFT JOIN subscriptions s ON s.center_id = c.id AND s.status = 'active' AND s.ends_at > NOW()
      LEFT JOIN plans p ON p.id = s.plan_id ORDER BY c.id DESC`);
    const plans = await billing.listPlans();
    res.render('admin', { title: 'مدیریت سامانه', centers, plans, tests: billing.TESTS });
  } catch (e) { next(e); }
});

app.get('/admin/health', admin, async (req, res, next) => {
  try {
    res.render('admin_health', { title: 'عیب‌یابی سامانه', report: await runHealth() });
  } catch (e) { next(e); }
});

app.post('/admin/centers', admin, async (req, res, next) => {
  try {
    const b = req.body;
    const email = String(b.owner_email || '').trim().toLowerCase();
    const name = String(b.name || '').trim();
    if (!name || !sec.validEmail(email) || !sec.validPassword(String(b.owner_password || ''))) {
      return fail(res, '/admin', `اطلاعات مرکز ناقص یا نامعتبر است (رمز مدیر حداقل ${sec.MIN_PASSWORD} کاراکتر).`);
    }
    if (await db.one('SELECT id FROM users WHERE email = ?', [email])) return fail(res, '/admin', 'این ایمیل قبلاً ثبت شده است.');
    const id = await clinic.createCenterWithOwner({
      name: name.slice(0, 200), phone: String(b.phone || '').slice(0, 40), address: String(b.address || '').slice(0, 500),
      ownerName: String(b.owner_name || 'مدیر مرکز').slice(0, 200), ownerEmail: email,
      ownerPasswordHash: await sec.hashPassword(String(b.owner_password)),
    });
    await sec.audit(id, req.user.id, 'center.create', `center:${id}`, req.ip);
    ok(res, '/admin', 'مرکز و مدیر آن ایجاد شد.');
  } catch (e) { next(e); }
});

app.post('/admin/centers/:id/reset-password', admin, async (req, res, next) => {
  try {
    const pw = String(req.body.password || '');
    if (!sec.validPassword(pw)) return fail(res, '/admin', `رمز جدید حداقل ${sec.MIN_PASSWORD} کاراکتر باشد.`);
    const owner = await db.one("SELECT id FROM users WHERE center_id = ? AND role = 'center_owner' ORDER BY id LIMIT 1", [Number(req.params.id)]);
    if (!owner) return fail(res, '/admin', 'مدیر این مرکز پیدا نشد.');
    await db.query('UPDATE users SET password_hash = ?, failed_logins = 0, locked_until = NULL WHERE id = ?', [await sec.hashPassword(pw), owner.id]);
    await sec.destroyUserSessions(owner.id);
    await sec.audit(Number(req.params.id), req.user.id, 'center.owner_password_reset', `user:${owner.id}`, req.ip);
    ok(res, '/admin', 'رمز مدیر مرکز بازنشانی شد و نشست‌های قبلی او بسته شد.');
  } catch (e) { next(e); }
});

app.post('/admin/plans', admin, async (req, res, next) => {
  try {
    const tests = [].concat(req.body.tests || []).filter((t) => billing.TESTS[t]);
    const id = await billing.createPlan({
      name: String(req.body.name || '').trim().slice(0, 150),
      price: Math.max(0, Number(req.body.price) || 0),
      maxPatients: Math.min(100000, Math.max(1, Number(req.body.max_patients) || 1)),
      durationDays: Math.min(3650, Math.max(1, Number(req.body.duration_days) || 30)),
      tests,
    });
    await sec.audit(null, req.user.id, 'plan.create', `plan:${id}`, req.ip);
    ok(res, '/admin', 'پلن ایجاد شد.');
  } catch (e) {
    if (e.expose) return fail(res, '/admin', e.message);
    next(e);
  }
});

app.post('/admin/subscriptions', admin, async (req, res, next) => {
  try {
    const id = await billing.activateSubscription({
      centerId: Number(req.body.center_id), planId: Number(req.body.plan_id),
      paymentRef: String(req.body.payment_ref || '').slice(0, 190),
    });
    await sec.audit(Number(req.body.center_id), req.user.id, 'subscription.activate', `subscription:${id}`, req.ip);
    ok(res, '/admin', 'بسته برای مرکز فعال شد.');
  } catch (e) {
    if (e.expose) return fail(res, '/admin', e.message);
    next(e);
  }
});

app.post('/admin/centers/:id/status', admin, async (req, res, next) => {
  try {
    const status = req.body.status === 'suspended' ? 'suspended' : 'active';
    await db.query('UPDATE centers SET status = ? WHERE id = ?', [status, Number(req.params.id)]);
    await sec.audit(Number(req.params.id), req.user.id, 'center.status', status, req.ip);
    ok(res, '/admin', 'وضعیت مرکز به‌روز شد.');
  } catch (e) { next(e); }
});

// ---------- Center area ----------
const center = sec.requireRole('center_owner', 'secretary', 'clinician');
const ownerOnly = sec.requireRole('center_owner');
const clinicalRoles = sec.requireRole('center_owner', 'clinician');
const canCreate = sec.requireRole('center_owner', 'secretary');
const isCreator = (u) => ['center_owner', 'secretary'].includes(u.role);
const canSeeReport = (u) => ['center_owner', 'clinician'].includes(u.role);

async function availableTests(centerId) {
  const sub = await billing.activeSubscription(centerId);
  return { sub, available: sub ? sub.tests.map((k) => ({ key: k, title: billing.TESTS[k] })) : [] };
}

app.get('/c', center, async (req, res, next) => {
  try {
    const { sub } = await availableTests(req.user.center_id);
    const assignments = await clinic.listAssignments(req.user.center_id, { limit: 10 });
    const stats = await db.one(`SELECT
        SUM(status='pending') AS pending, SUM(status='in_progress') AS running,
        SUM(status='completed') AS completed, COUNT(*) AS total
      FROM assignments WHERE center_id = ?`, [req.user.center_id]);
    res.render('center_dashboard', { title: 'داشبورد مرکز', sub, assignments, stats, GENDER_FA, STATUS_FA: clinic.STATUS_FA });
  } catch (e) { next(e); }
});

app.get('/c/assignments', center, async (req, res, next) => {
  try {
    const status = Object.keys(clinic.STATUS_FA).includes(req.query.status) ? req.query.status : null;
    const rows = await clinic.listAssignments(req.user.center_id, { status, limit: 300 });
    res.render('assignments', { title: 'ارجاع‌ها', rows, status, STATUS_FA: clinic.STATUS_FA, canCreate: isCreator(req.user) });
  } catch (e) { next(e); }
});

app.get('/c/assignments/new', canCreate, async (req, res, next) => {
  try {
    const { sub, available } = await availableTests(req.user.center_id);
    res.render('assignment_new', { title: 'ارجاع آزمون جدید', sub, available, error: null });
  } catch (e) { next(e); }
});

app.post('/c/assignments', canCreate, async (req, res, next) => {
  try {
    const created = await clinic.createAssignment({ user: req.user, testKey: String(req.body.test_key || ''), ip: req.ip });
    res.redirect(`/c/assignments/${created.id}?new=1`);
  } catch (e) {
    if (e.expose) {
      const { sub, available } = await availableTests(req.user.center_id);
      return res.status(400).render('assignment_new', { title: 'ارجاع آزمون جدید', sub, available, error: e.message });
    }
    next(e);
  }
});

async function renderAssignment(req, res, next, printMode) {
  try {
    const a = await clinic.getAssignment(req.user.center_id, Number(req.params.id));
    if (!a) return res.status(404).render('error', { title: 'یافت نشد', message: 'این ارجاع پیدا نشد.' });
    const token = clinic.assignmentToken(a);
    const link = token && a.status === 'pending' ? `${config().baseUrl}/t/${token}` : null;
    const qr = link ? await QRCode.toDataURL(link, { margin: 1, width: 360, errorCorrectionLevel: 'M' }) : null;
    const reportRow = await clinic.getReport(req.user.center_id, a.id);
    const view = {
      title: printMode ? 'کارت مراجعه' : 'جزئیات ارجاع', a, qr, link,
      report: canSeeReport(req.user) && reportRow ? reportRow.data : null,
      hasReport: !!reportRow, locked: !!(reportRow && reportRow.locked_at),
      testTitle: testTitle(a), isNew: req.query.new === '1',
      STATUS_FA: clinic.STATUS_FA, GENDER_FA, canSeeReport: canSeeReport(req.user),
      canCancel: a.status === 'pending' && isCreator(req.user),
    };
    res.render(printMode ? 'assignment_print' : 'assignment', view);
  } catch (e) { next(e); }
}

app.get('/c/assignments/:id', center, (req, res, next) => renderAssignment(req, res, next, false));
app.get('/c/assignments/:id/print', center, (req, res, next) => renderAssignment(req, res, next, true));

app.post('/c/assignments/:id/cancel', canCreate, async (req, res, next) => {
  try {
    const done = await clinic.cancelAssignment({ user: req.user, assignmentId: Number(req.params.id), ip: req.ip });
    if (!done) return fail(res, `/c/assignments/${Number(req.params.id)}`, 'فقط ارجاعی که هنوز اسکن نشده قابل لغو است.');
    ok(res, '/c/assignments', 'ارجاع لغو شد و یک واحد از سهمیه برگشت.');
  } catch (e) { next(e); }
});

app.get('/c/patients', center, async (req, res, next) => {
  try {
    res.render('patients', { title: 'مراجعین', patients: await clinic.listPatients(req.user.center_id), canSeeReport: canSeeReport(req.user), GENDER_FA });
  } catch (e) { next(e); }
});

app.get('/c/reports/:assignmentId', clinicalRoles, async (req, res, next) => {
  try {
    const id = Number(req.params.assignmentId);
    const r = await clinic.getReport(req.user.center_id, id);
    if (!r) return res.status(404).render('error', { title: 'گزارش یافت نشد', message: 'گزارشی برای این آزمون ثبت نشده است.' });
    const a = await clinic.getAssignment(req.user.center_id, id);
    const events = await db.query('SELECT type, COUNT(*) AS n FROM assessment_events WHERE assignment_id = ? AND center_id = ? GROUP BY type', [id, req.user.center_id]);
    await sec.audit(req.user.center_id, req.user.id, 'report.view', `assignment:${id}`, req.ip);
    res.render('report', { title: 'گزارش آزمون', a, data: r.data, locked: !!r.locked_at, events, E });
  } catch (e) { next(e); }
});

app.post('/c/reports/:assignmentId/lock', clinicalRoles, async (req, res, next) => {
  try {
    const id = Number(req.params.assignmentId);
    await clinic.lockReport({ user: req.user, assignmentId: id, ip: req.ip });
    ok(res, `/c/reports/${id}`, 'گزارش تأیید و قفل شد.');
  } catch (e) { next(e); }
});

app.get('/c/users', ownerOnly, async (req, res, next) => {
  try {
    res.render('users', { title: 'کاربران مرکز', users: await clinic.listUsers(req.user.center_id), error: null, roleFa: ROLE_FA, me: req.user });
  } catch (e) { next(e); }
});

app.post('/c/users', ownerOnly, async (req, res, next) => {
  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    const pw = String(req.body.password || '');
    const fullName = String(req.body.full_name || '').trim().slice(0, 200);
    const role = String(req.body.role || '');
    let error = null;
    if (!fullName) error = 'نام کاربر را وارد کنید.';
    else if (!sec.validEmail(email)) error = 'ایمیل معتبر وارد کنید.';
    else if (!sec.validPassword(pw)) error = `رمز اولیه حداقل ${sec.MIN_PASSWORD} کاراکتر باشد.`;
    else if (!clinic.CENTER_ROLES.includes(role)) error = 'نقش نامعتبر است.';
    if (error) {
      const users = await clinic.listUsers(req.user.center_id);
      return res.status(400).render('users', { title: 'کاربران مرکز', users, error, roleFa: ROLE_FA, me: req.user });
    }
    await clinic.createUser({ centerId: req.user.center_id, role, email, passwordHash: await sec.hashPassword(pw), fullName });
    await sec.audit(req.user.center_id, req.user.id, 'user.create', email, req.ip);
    ok(res, '/c/users', 'کاربر ایجاد شد. رمز اولیه را به او بدهید تا پس از ورود تغییر دهد.');
  } catch (e) {
    if (e.expose) return fail(res, '/c/users', e.message);
    next(e);
  }
});

app.post('/c/users/:id/active', ownerOnly, async (req, res, next) => {
  try {
    const active = req.body.active === '1';
    const id = await clinic.setUserActive({ actor: req.user, targetId: Number(req.params.id), active });
    await sec.audit(req.user.center_id, req.user.id, active ? 'user.activate' : 'user.deactivate', `user:${id}`, req.ip);
    ok(res, '/c/users', active ? 'کاربر فعال شد.' : 'کاربر غیرفعال شد و نشست‌هایش بسته شد.');
  } catch (e) {
    if (e.expose) return fail(res, '/c/users', e.message);
    next(e);
  }
});

// ---------- Patient flow (QR) ----------
app.use('/t/:token', sec.patientLimiter);

async function loadPatientAssignment(req, res) {
  const a = await testing.findByTokenHash(sha256(req.params.token));
  if (!a) {
    res.status(404).render('patient_message', { title: 'لینک نامعتبر', message: 'این لینک معتبر نیست. از منشی مرکز کد QR جدید بخواهید.' });
    return null;
  }
  return a;
}

const ptCookieHash = (req) => (req.cookies && req.cookies[PT_COOKIE] ? sha256(req.cookies[PT_COOKIE]) : null);
const testTitle = (a) => billing.TESTS[a.test_key] || a.test_key;

app.get('/t/:token', noStore, async (req, res, next) => {
  try {
    const a = await loadPatientAssignment(req, res);
    if (!a) return;
    if (a.status === 'completed') return res.render('patient_message', { title: 'آزمون تکمیل شده', message: 'این آزمون قبلاً کامل شده است. نتیجه را از مرکز خود پیگیری کنید.' });
    if (a.status === 'expired' || a.status === 'cancelled') return res.render('patient_message', { title: 'لینک منقضی شده', message: 'مهلت این لینک تمام شده یا لغو شده است. از منشی مرکز لینک جدید بخواهید.' });
    if (a.status === 'in_progress') {
      if (testing.isBoundTo(a, ptCookieHash(req))) return res.redirect(`/t/${req.params.token}/test`);
      return res.status(403).render('patient_message', { title: 'دستگاه دیگر', message: 'این آزمون روی دستگاه دیگری در حال انجام است.' });
    }
    if (!req.cookies[PT_COOKIE]) res.cookie(PT_COOKIE, randomToken(24), { ...sec.cookieOpts(), path: '/t' });
    res.render('patient_register', {
      title: 'ثبت‌نام آزمون', token: req.params.token, consentVersion: CONSENT_VERSION,
      error: null, form: {}, test: testTitle(a), GENDER_FA, cookieMissing: false,
    });
  } catch (e) { next(e); }
});

app.post('/t/:token/register', noStore, async (req, res, next) => {
  try {
    const a = await loadPatientAssignment(req, res);
    if (!a) return;
    const b = req.body;
    const form = {
      first_name: String(b.first_name || '').trim().slice(0, 100),
      last_name: String(b.last_name || '').trim().slice(0, 100),
      birth_year: Number(b.birth_year),
      gender: GENDERS.includes(b.gender) ? b.gender : 'unspecified',
      education: String(b.education || '').trim().slice(0, 100),
      phone: String(b.phone || '').replace(/[^0-9+]/g, '').slice(0, 20),
    };
    const year = new Date().getFullYear();
    const errors = [];
    if (form.first_name.length < 2 || form.last_name.length < 2) errors.push('نام و نام خانوادگی را کامل وارد کنید.');
    if (!Number.isInteger(form.birth_year) || form.birth_year < year - 110 || form.birth_year > year - 5) errors.push('سال تولد معتبر نیست.');
    if (b.consent !== 'yes') errors.push('برای ادامه باید با پردازش اطلاعات خود موافقت کنید.');
    const cookieMissing = !req.cookies[PT_COOKIE];
    if (cookieMissing) errors.push('کوکی مرورگر فعال نیست. آن را فعال کنید و دوباره QR را اسکن کنید.');
    if (errors.length) {
      return res.status(400).render('patient_register', {
        title: 'ثبت‌نام آزمون', token: req.params.token, consentVersion: CONSENT_VERSION,
        error: errors.join(' '), form, test: testTitle(a), GENDER_FA, cookieMissing,
      });
    }
    await testing.register({ assignmentId: a.id, cookieHash: ptCookieHash(req), data: { ...form, consent_version: CONSENT_VERSION } });
    res.redirect(`/t/${req.params.token}/test`);
  } catch (e) {
    if (e.expose) return res.status(e.status || 400).render('patient_message', { title: 'خطا', message: e.message });
    next(e);
  }
});

app.get('/t/:token/test', noStore, async (req, res, next) => {
  try {
    const a = await loadPatientAssignment(req, res);
    if (!a) return;
    if (a.status === 'completed') return res.redirect(`/t/${req.params.token}/done`);
    if (!testing.isBoundTo(a, ptCookieHash(req)) || a.status !== 'in_progress') return res.redirect(`/t/${req.params.token}`);
    const cur = await testing.currentItem(a);
    if (!cur) return res.redirect(`/t/${req.params.token}/done`);
    res.render('patient_test', {
      title: 'آزمون', token: req.params.token, item: cur.item, answered: cur.answered,
      progress: testing.progressPercent(cur.answered), scale: E.loadContent().bank.scale,
    });
  } catch (e) { next(e); }
});

app.post('/t/:token/answer', noStore, async (req, res, next) => {
  try {
    const a = await loadPatientAssignment(req, res);
    if (!a) return;
    const r = await testing.submit({ assignmentId: a.id, cookieHash: ptCookieHash(req), itemId: req.body.item_id, response: req.body.response });
    res.redirect(r.done ? `/t/${req.params.token}/done` : `/t/${req.params.token}/test`);
  } catch (e) {
    if (e.status === 409) return res.redirect(`/t/${req.params.token}/test`);
    if (e.expose) return res.status(e.status || 400).render('patient_message', { title: 'خطا', message: e.message });
    next(e);
  }
});

app.post('/t/:token/event', async (req, res, next) => {
  try {
    const a = await loadPatientAssignment(req, res);
    if (!a) return;
    await testing.recordEvent({ assignment: a, cookieHash: ptCookieHash(req), type: String((req.body && req.body.type) || '') });
    res.status(204).end();
  } catch (e) { next(e); }
});

app.get('/t/:token/done', noStore, async (req, res, next) => {
  try {
    const a = await loadPatientAssignment(req, res);
    if (!a) return;
    if (a.status !== 'completed') return res.redirect(`/t/${req.params.token}`);
    res.render('patient_message', { title: 'پایان آزمون', message: 'آزمون شما با موفقیت ثبت شد. از همکاری شما سپاسگزاریم. نتیجه‌ی آزمون توسط روان‌شناس مرکز بررسی و در صورت نیاز با شما در میان گذاشته می‌شود.' });
  } catch (e) { next(e); }
});

// ---------- Errors ----------
app.use((req, res) => {
  res.status(404).render('error', { title: 'یافت نشد', message: 'صفحه‌ی مورد نظر پیدا نشد.' });
});

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (err.code === 'EBADCSRFTOKEN') return res.status(403).render('error', { title: 'خطای امنیتی', message: 'درخواست معتبر نیست.' });
  if (err.type === 'entity.parse.failed' || err.type === 'entity.too.large') return res.status(400).render('error', { title: 'درخواست نامعتبر', message: 'داده‌ی ارسال‌شده قابل پردازش نیست.' });
  console.error('[error]', err && err.stack ? err.stack : err);
  res.status(500).render('error', { title: 'خطای سامانه', message: 'خطایی رخ داد. اگر ادامه داشت، از بخش عیب‌یابی مدیر سامانه وضعیت را بررسی کنید.' });
});

/** Redirect with a one-line message in the query string (shown as a flash notice). */
function ok(res, to, text) { res.redirect(to + (to.includes('?') ? '&' : '?') + 'msg=' + encodeURIComponent(text)); }
function fail(res, to, text) { res.redirect(to + (to.includes('?') ? '&' : '?') + 'err=' + encodeURIComponent(text)); }

module.exports = { app, GENDER_FA, ROLE_FA };
