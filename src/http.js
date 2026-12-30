'use strict';
/** کمک‌های مشترک مسیرها: پیام‌های فلش، الگوی PRG، و ارسال صفحه‌ها */
const { DomainError } = require('./services/accounts');
const { csrfToken } = require('./security');
const { layout } = require('./views/layout');
const { navFor } = require('./navigation');

function flash(req, tone, text) {
  if (req.session) req.session.flash = { tone, text };
}

function takeFlash(req) {
  if (!req.session || !req.session.flash) return null;
  const f = req.session.flash;
  delete req.session.flash;
  return f;
}

/** خطای قابل نمایش به کاربر را روی صفحه‌ی قبلی فلش می‌کند (الگوی Post/Redirect/Get) */
function failBack(req, res, back, err) {
  if (err instanceof DomainError) {
    flash(req, 'danger', err.message);
  } else {
    console.error('[request error]', req.method, req.path, err && err.stack ? err.stack : err);
    flash(req, 'danger', 'خطای داخلی رخ داد. دوباره تلاش کنید؛ اگر تکرار شد، با پشتیبانی تماس بگیرید.');
  }
  return res.redirect(303, back);
}

function sendPage(req, res, { status = 200, title, content, mode = 'public', user = null, centerName = '', nav = [], activePath = '', header = '', bodyClass = '' }) {
  const html = layout({
    title,
    content,
    mode,
    user,
    centerName,
    nav,
    activePath: activePath || req.path,
    flash: takeFlash(req),
    csrf: csrfToken(req),
    header,
    bodyClass,
  });
  res.status(status).type('html').send(html);
}

/** Wrapper برای هندلرهای async تا خطاها به میان‌افزار خطا برسند */
function wrap(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}

/** صفحه‌ی داخلی سامانه (با منوی کناری و نام مرکز) */
function sendStaff(req, res, opts) {
  return sendPage(req, res, {
    mode: 'staff',
    user: req.user,
    centerName: (req.user && req.user.center_name) || '',
    nav: navFor(req.user),
    activePath: opts.activePath || req.path,
    ...opts,
  });
}

module.exports = { flash, takeFlash, failBack, sendPage, sendStaff, wrap };
