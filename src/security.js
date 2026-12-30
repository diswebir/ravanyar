'use strict';
const bcrypt = require('bcryptjs');
const { rateLimit } = require('express-rate-limit');
const { randomToken, sha256, safeEqual } = require('./crypto');
const db = require('./db');

const SESSION_HOURS = 12;
const SESSION_COOKIE = 'xs_sid';
const CSRF_COOKIE = 'xs_csrf';
const MIN_PASSWORD = 10;

const hashPassword = (pw) => bcrypt.hash(pw, 12);
const verifyPassword = (pw, hash) => bcrypt.compare(pw, hash);

function isHttps() {
  return (process.env.BASE_URL || '').startsWith('https://');
}

function cookieOpts(maxAgeMs) {
  const o = { httpOnly: true, sameSite: 'lax', secure: isHttps(), path: '/' };
  if (maxAgeMs) o.maxAge = maxAgeMs;
  return o;
}

async function createSession(res, userId) {
  const sid = randomToken(32);
  const expires = new Date(Date.now() + SESSION_HOURS * 3600e3);
  await db.query('INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)', [sha256(sid), userId, expires]);
  // Opportunistic cleanup keeps the sessions table small on shared hosting.
  db.query('DELETE FROM sessions WHERE expires_at < NOW()').catch(() => {});
  res.cookie(SESSION_COOKIE, sid, cookieOpts(SESSION_HOURS * 3600e3));
}

async function destroySession(req, res) {
  const sid = req.cookies && req.cookies[SESSION_COOKIE];
  if (sid) await db.query('DELETE FROM sessions WHERE id = ?', [sha256(sid)]);
  res.clearCookie(SESSION_COOKIE, { path: '/' });
}

async function destroyUserSessions(userId) {
  await db.query('DELETE FROM sessions WHERE user_id = ?', [userId]);
}

/** Loads the logged-in user (if any) into req.user and res.locals.user. */
async function loadUser(req, res, next) {
  try {
    const sid = req.cookies && req.cookies[SESSION_COOKIE];
    req.user = null;
    if (sid) {
      const u = await db.one(`SELECT u.id, u.center_id, u.role, u.email, u.full_name, u.active,
          c.status AS center_status, c.name AS center_name
        FROM sessions s JOIN users u ON u.id = s.user_id
        LEFT JOIN centers c ON c.id = u.center_id
        WHERE s.id = ? AND s.expires_at > NOW()`, [sha256(sid)]);
      if (u && u.active && (!u.center_id || u.center_status === 'active')) req.user = u;
    }
    res.locals.user = req.user;
    next();
  } catch (e) {
    next(e);
  }
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) return res.redirect('/login');
    if (!roles.includes(req.user.role)) {
      return res.status(403).render('error', { title: 'دسترسی ندارید', message: 'اجازه‌ی دسترسی به این صفحه را ندارید.' });
    }
    next();
  };
}

/** Double-submit CSRF: a random cookie that must be echoed in every unsafe request. */
function csrf(req, res, next) {
  let token = req.cookies && req.cookies[CSRF_COOKIE];
  if (!token) {
    token = randomToken(24);
    res.cookie(CSRF_COOKIE, token, cookieOpts());
  }
  req.csrfToken = token;
  res.locals.csrf = token;
  if (req.method === 'POST') {
    const sent = (req.body && req.body._csrf) || req.get('x-csrf-token');
    if (!sent || !safeEqual(sent, token)) {
      return res.status(403).render('error', { title: 'خطای امنیتی', message: 'درخواست معتبر نیست. صفحه را دوباره باز کنید و تلاش کنید.' });
    }
  }
  next();
}

const msg = (text) => ({ standardHeaders: 'draft-7', legacyHeaders: false, message: text });

// Limits are relaxed under NODE_ENV=test so automated end-to-end runs are not throttled.
const testEnv = () => process.env.NODE_ENV === 'test';
const loginLimiter = rateLimit({ windowMs: 15 * 60e3, limit: 15, skip: testEnv, ...msg('تعداد تلاش‌های ورود بیش از حد است. ۱۵ دقیقه بعد دوباره تلاش کنید.') });
const patientLimiter = rateLimit({ windowMs: 60e3, limit: 300, skip: testEnv, ...msg('درخواست‌ها بیش از حد است. کمی صبر کنید.') });

async function audit(centerId, userId, action, target, ip) {
  await db.query('INSERT INTO audit_logs (center_id, user_id, action, target, ip) VALUES (?, ?, ?, ?, ?)',
    [centerId || null, userId || null, action, target ? String(target).slice(0, 190) : null, ip ? String(ip).slice(0, 64) : null]);
}

function validPassword(pw) {
  return typeof pw === 'string' && pw.length >= MIN_PASSWORD && pw.length <= 200;
}

function validEmail(e) {
  return typeof e === 'string' && e.length <= 190 && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e);
}

module.exports = {
  hashPassword, verifyPassword, createSession, destroySession, destroyUserSessions, loadUser, requireRole,
  csrf, loginLimiter, patientLimiter, audit, cookieOpts, validPassword, validEmail,
  SESSION_COOKIE, CSRF_COOKIE, MIN_PASSWORD,
};
