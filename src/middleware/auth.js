'use strict';
const accounts = require('../services/accounts');
const { sendPage } = require('../http');
const { PERMISSIONS, can } = require('../permissions');
const { notFoundPage } = require('../views/public');


/** کاربر فعلی را از پایگاه‌داده می‌خواند تا غیرفعال‌سازی یا تغییر نقش بلافاصله اثر کند */
async function loadUser(req, res, next) {
  try {
    if (!req.session || !req.session.uid) return next();
    const user = await accounts.findUserById(req.session.uid);
    if (!user || !user.is_active) {
      return req.session.regenerate(() => next());
    }
    req.user = user;
    return next();
  } catch (err) {
    return next(err);
  }
}

function requireUser(req, res, next) {
  if (!req.user) return res.redirect(303, '/login');
  return next();
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) return res.redirect(303, '/login');
    if (!roles.includes(req.user.role)) {
      return sendPage(req, res, {
        status: 403,
        title: 'دسترسی ندارید',
        content: '<section class="card narrow center-text"><h1>دسترسی ندارید</h1><p>این بخش برای نقش شما فعال نیست.</p></section>',
        mode: 'public',
      });
    }
    return next();
  };
}

/** مدیر سامانه نباید به داده‌ی مراجعین یک مرکز دسترسی داشته باشد */
function requireCenterUser(req, res, next) {
  if (!req.user) return res.redirect(303, '/login');
  if (req.user.role === 'admin' || !req.user.center_id) {
    return res.redirect(303, '/admin');
  }
  return next();
}

function notFound(req, res) {
  return sendPage(req, res, { status: 404, title: 'یافت نشد', content: notFoundPage(), mode: 'public' });
}

module.exports = { PERMISSIONS, can, loadUser, requireUser, requireRole, requireCenterUser, notFound };
