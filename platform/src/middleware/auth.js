/**
 * auth.js — احراز هویت، نقش‌ها و جداسازی مراکز
 */
'use strict';

const { queryOne } = require('../db/pool');

const CENTER_ROLES = ['center_admin', 'center_staff'];

function forbidden(res, message) {
  return res.status(403).render('error', { title: 'دسترسی غیرمجاز', message });
}

/**
 * اعتبار حساب را در هر درخواست بررسی می‌کند:
 * کاربر غیرفعال یا مرکز غیرفعال → نشست پاک و خروج.
 */
async function verifySession(req, res, next) {
  const u = req.session && req.session.user;
  if (!u) return next();
  try {
    const row = await queryOne(
      `SELECT u.is_active, c.is_active AS center_active
         FROM users u LEFT JOIN centers c ON c.id = u.center_id
        WHERE u.id = ?`,
      [u.id]
    );
    const userOk = row && row.is_active === 1;
    const centerOk = !CENTER_ROLES.includes(u.role) || (row && row.center_active === 1);
    if (!userOk || !centerOk) {
      return req.session.destroy(() => res.redirect('/auth/login?reason=inactive'));
    }
  } catch (e) {
    console.error('verifySession:', e.message);
  }
  return next();
}

/** کاربر باید لاگین کرده باشد */
function requireLogin(req, res, next) {
  if (!req.session || !req.session.user) {
    return res.redirect('/auth/login?next=' + encodeURIComponent(req.originalUrl));
  }
  return next();
}

/** فقط ابرمدیر سیستم */
function requireSuperAdmin(req, res, next) {
  if (!req.session || !req.session.user || req.session.user.role !== 'super_admin') {
    return forbidden(res, 'این بخش فقط برای ابرمدیر سیستم است.');
  }
  return next();
}

/** ادمین مرکز یا کارمند مرکز (با center_id معتبر) */
function requireCenterStaff(req, res, next) {
  const u = req.session && req.session.user;
  if (!u || !CENTER_ROLES.includes(u.role)) {
    return forbidden(res, 'این بخش فقط برای کاربران مراکز است.');
  }
  if (!u.center_id) {
    return forbidden(res, 'حساب کاربری شما به مرکزی متصل نیست. با مدیر سیستم تماس بگیرید.');
  }
  return next();
}

/** آیا کاربر به داده این مرکز دسترسی دارد؟ (ابرمدیر: بله) */
function canAccessCenter(user, centerId) {
  if (!user) return false;
  if (user.role === 'super_admin') return true;
  return Number(user.center_id) === Number(centerId);
}

module.exports = {
  CENTER_ROLES,
  verifySession,
  requireLogin,
  requireSuperAdmin,
  requireCenterStaff,
  canAccessCenter,
};
