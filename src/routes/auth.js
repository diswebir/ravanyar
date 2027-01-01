'use strict';
const express = require('express');
const rateLimit = require('express-rate-limit');
const db = require('../db');
const config = require('../config');
const { verifyPassword, hashPassword, passwordError, checkCsrf, sha256 } = require('../security');
const { audit } = require('../services/audit');
const { flash, requireAuth } = require('../middleware/auth');
const { destroyUserSessions } = require('../sessionStore');

const router = express.Router();
// هش ثابت bcrypt (دور ۱۲) برای جلوگیری از افشای وجود ایمیل از طریق زمان پاسخ (timing user enumeration)
const DUMMY_HASH = '$2a$12$C6UzMDM.H6dfI/f/IKxGhuX.rN/7c8A8gB0lC2H3K4M5N6O7P8Q9R';

const loginLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 25,
  skip: () => process.env.NODE_ENV === 'test',
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: 'تعداد تلاش‌های ورود بیش از حد مجاز است. لطفاً ۱۰ دقیقه صبر کنید.',
});

const DEFAULT_DEMO_ACCOUNTS = [
  { role: 'admin', roleLabel: 'مدیر کلینیک (دمو)', email: 'admin@clinic.local', password: 'Clinic#2026!Ok' },
  { role: 'psychologist', roleLabel: 'روان‌شناس', email: 'doctor@clinic.local', password: 'Doctor#2026!Ok' },
  { role: 'secretary', roleLabel: 'منشی', email: 'secretary@clinic.local', password: 'Sec#2026!Ok' },
];

async function loadDemoAccounts() {
  const rawCfg = config.readConfigFile();
  if (!rawCfg.demoImported) return [];
  const candidates = rawCfg.demoSummary && Array.isArray(rawCfg.demoSummary.accounts) && rawCfg.demoSummary.accounts.length
    ? rawCfg.demoSummary.accounts
    : DEFAULT_DEMO_ACCOUNTS;
  const emails = candidates.map((a) => String(a.email || '').trim().toLowerCase()).filter(Boolean);
  if (!emails.length) return [];
  const placeholders = emails.map(() => '?').join(', ');
  const activeRows = await db.query(
    `SELECT email FROM users WHERE status = 'active' AND email IN (${placeholders})`,
    emails
  );
  const activeSet = new Set(activeRows.map((r) => String(r.email || '').toLowerCase()));
  return candidates.filter((a) => activeSet.has(String(a.email || '').toLowerCase()));
}

router.get('/login', async (req, res, next) => {
  try {
    if (req.user) return res.redirect('/dashboard');
    const demoAccounts = await loadDemoAccounts();
    res.render('login', { title: 'ورود به کلینیک', error: null, email: '', demoAccounts });
  } catch (err) {
    next(err);
  }
});

router.post('/login', loginLimiter, checkCsrf, async (req, res, next) => {
  const email = String(req.body.email || '').trim().toLowerCase().slice(0, 190);
  const password = String(req.body.password || '');
  const fail = async (status, msg) => {
    const demoAccounts = await loadDemoAccounts().catch(() => []);
    return res.status(status).render('login', { title: 'ورود به کلینیک', error: msg, email, demoAccounts });
  };
  try {
    const u = email ? await db.one('SELECT * FROM users WHERE email = ?', [email]) : null;
    if (u && u.locked_until && new Date(u.locked_until) > new Date()) {
      return fail(429, 'این حساب به دلیل تلاش‌های ناموفق متعدد موقتاً قفل است. ۱۵ دقیقه بعد دوباره تلاش کنید.');
    }
    const hashToCheck = u && u.password_hash ? u.password_hash : DUMMY_HASH;
    const passMatch = await verifyPassword(password, hashToCheck);
    const ok = Boolean(u && u.status === 'active' && passMatch);
    if (!ok) {
      if (u) {
        const n = Number(u.failed_logins || 0) + 1;
        const lock = n >= 8 ? new Date(Date.now() + 15 * 60 * 1000) : null;
        await db.query('UPDATE users SET failed_logins = ?, locked_until = ? WHERE id = ?', [n, lock, u.id]);
      }
      await audit(req, 'auth.login_failed', { actorId: null, target: sha256(email).slice(0, 16) });
      return fail(401, 'ایمیل یا رمز عبور اشتباه است.');
    }

    await db.query('UPDATE users SET failed_logins = 0, locked_until = NULL, last_login_at = NOW() WHERE id = ?', [u.id]);
    await new Promise((resolve, reject) => req.session.regenerate((err) => (err ? reject(err) : resolve())));
    req.session.userId = u.id;
    await new Promise((resolve, reject) => req.session.save((err) => (err ? reject(err) : resolve())));
    await audit(req, 'auth.login', { actorId: u.id });
    return res.redirect('/dashboard');
  } catch (err) {
    next(err);
  }
});

router.post('/logout', checkCsrf, async (req, res) => {
  if (req.user) await audit(req, 'auth.logout');
  req.session.destroy(() => {
    res.clearCookie('rc.sid');
    res.redirect('/login');
  });
});

router.get('/account/password', requireAuth, (req, res) => {
  res.render('clinic/password', { title: 'تغییر رمز عبور' });
});

router.post('/account/password', requireAuth, checkCsrf, async (req, res, next) => {
  try {
    const cur = String(req.body.current_password || '');
    const nextPw = String(req.body.new_password || '');
    const confirm = String(req.body.confirm_password || '');
    const u = await db.one('SELECT password_hash FROM users WHERE id = ?', [req.user.id]);
    if (!(await verifyPassword(cur, u.password_hash))) {
      flash(req, 'error', 'رمز عبور فعلی نادرست است.');
      return res.redirect('/account/password');
    }
    const err = passwordError(nextPw);
    if (err) {
      flash(req, 'error', err);
      return res.redirect('/account/password');
    }
    if (nextPw !== confirm) {
      flash(req, 'error', 'تکرار رمز جدید با آن مطابقت ندارد.');
      return res.redirect('/account/password');
    }
    if (nextPw === cur) {
      flash(req, 'error', 'رمز عبور جدید باید با رمز فعلی متفاوت باشد.');
      return res.redirect('/account/password');
    }
    await db.query('UPDATE users SET password_hash = ? WHERE id = ?', [await hashPassword(nextPw), req.user.id]);
    // Bug #17: باطل‌سازی سایر نشست‌های فعال همان کاربر پس از تغییر رمز عبور
    await destroyUserSessions(req.user.id, req.sessionID);
    await audit(req, 'auth.password_change');
    flash(req, 'ok', 'رمز عبور تغییر یافت و سایر نشست‌های فعال شما بسته شدند.');
    res.redirect('/account/password');
  } catch (err) {
    next(err);
  }
});

module.exports = router;
