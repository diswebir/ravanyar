/**
 * auth.js — احراز هویت و کنترل دسترسی (نقش‌محور + جداسازی مراکز)
 */
'use strict';

/** کاربر باید لاگین کرده باشد */
function requireLogin(req, res, next) {
  if (!req.session || !req.session.user) {
    return res.redirect('/auth/login?next=' + encodeURIComponent(req.originalUrl));
  }
  next();
}

/** فقط ابرمدیر سیستم */
function requireSuperAdmin(req, res, next) {
  if (!req.session || !req.session.user || req.session.user.role !== 'super_admin') {
    return res.status(403).render('error', { title: 'دسترسی غیرمجاز', message: 'این بخش فقط برای ابرمدیر سیستم است.' });
  }
  next();
}

/** ادمین مرکز یا کارمند مرکز */
function requireCenterStaff(req, res, next) {
  const u = req.session && req.session.user;
  if (!u || (u.role !== 'center_admin' && u.role !== 'center_staff')) {
    return res.status(403).render('error', { title: 'دسترسی غیرمجاز', message: 'این بخش فقط برای کاربران مراکز است.' });
  }
  if (!u.center_id) {
    return res.status(403).render('error', { title: 'دسترسی غیرمجاز', message: 'کاربر شما به مرکزی متصل نیست.' });
  }
  next();
}

/**
 * جداسازی داده‌ها: شناسه مرکز ورودی باید با مرکز کاربر یکی باشد
 * (یا کاربر ابرمدیر باشد)
 */
function assertCenterOwnership(req, centerId) {
  const u = req.session && req.session.user;
  if (!u) return false;
  if (u.role === 'super_admin') return true;
  return Number(u.center_id) === Number(centerId);
}

/** اگر کاربر ادمین مرکز است، center_id را به query تزریق می‌کند (محافظت) */
function injectCenterScope(req, res, next) {
  const u = req.session && req.session.user;
  if (u && u.center_id && u.role !== 'super_admin') {
    req.centerScope = Number(u.center_id);
  } else if (u && u.role === 'super_admin' && req.query.center_id) {
    req.centerScope = Number(req.query.center_id); // ابرمدیر می‌تواند مرکزی را انتخاب کند
  }
  next();
}

module.exports = {
  requireLogin,
  requireSuperAdmin,
  requireCenterStaff,
  assertCenterOwnership,
  injectCenterScope,
};
