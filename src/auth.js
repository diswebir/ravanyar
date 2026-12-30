'use strict';

const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const state = require('./state');
const { safeEqual } = require('../lib/security');

const BCRYPT_ROUNDS = 12;
// Used to keep login timing similar when the email does not exist.
const DUMMY_HASH = bcrypt.hashSync('dummy-password-for-timing', BCRYPT_ROUNDS);

function hashPassword(password) {
  return bcrypt.hash(password, BCRYPT_ROUNDS);
}

function verifyPassword(password, hash) {
  return bcrypt.compare(String(password ?? ''), hash || DUMMY_HASH);
}

function csrfToken(req) {
  if (!req.session.csrf) req.session.csrf = crypto.randomBytes(32).toString('hex');
  return req.session.csrf;
}

/** Rejects state-changing requests without a matching session token. */
function csrfProtection(req, res, next) {
  if (req.method !== 'POST') return next();
  const supplied = req.body && req.body._csrf;
  if (!req.session || !req.session.csrf || !safeEqual(supplied, req.session.csrf)) {
    return res.status(403).type('html').send(
      '<!doctype html><html lang="fa" dir="rtl"><meta charset="utf-8"><body style="font-family:sans-serif;padding:2rem">درخواست معتبر نیست. صفحه را تازه‌سازی کنید و دوباره تلاش کنید.</body></html>'
    );
  }
  return next();
}

/** Loads the signed-in user from the database on every request, so deactivation takes effect at once. */
async function attachUser(req, res, next) {
  req.user = null;
  const userId = req.session && req.session.userId;
  if (!userId || !state.pool) return next();
  try {
    const [rows] = await state.pool.execute(
      `SELECT u.id, u.name, u.email, u.role, u.tenant_id, u.active,
              t.name AS tenant_name, t.active AS tenant_active
       FROM users u LEFT JOIN tenants t ON t.id = u.tenant_id
       WHERE u.id = ? LIMIT 1`,
      [userId]
    );
    const u = rows[0];
    if (!u || !u.active || (u.role !== 'superadmin' && !u.tenant_active)) {
      return req.session.regenerate(() => next());
    }
    req.user = u;
    return next();
  } catch (err) {
    return next(err);
  }
}

function requireUser(req, res, next) {
  if (!req.user) return res.redirect('/login');
  return next();
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) return res.redirect('/login');
    if (!roles.includes(req.user.role)) return require('./render').sendError(req, res, 403, 'دسترسی مجاز نیست', 'این بخش برای نقش کاربری شما فعال نیست.');
    return next();
  };
}

function setFlash(req, type, text) {
  if (!req.session.flash) req.session.flash = [];
  req.session.flash.push({ type, text });
}

function takeFlash(req) {
  const list = req.session.flash || [];
  req.session.flash = [];
  return list;
}

module.exports = {
  hashPassword,
  verifyPassword,
  csrfToken,
  csrfProtection,
  attachUser,
  requireUser,
  requireRole,
  setFlash,
  takeFlash,
};
