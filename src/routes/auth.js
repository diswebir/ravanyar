'use strict';

const express = require('express');
const { rateLimit } = require('express-rate-limit');
const state = require('../state');
const { verifyPassword, requireUser, setFlash, csrfToken } = require('../auth');
const { normalizeEmail, validPassword } = require('../../lib/validation');
const { changeOwnPassword } = require('../services/users');
const { audit } = require('../services/audit');
const { sendPage } = require('../render');
const { field, button, pageHeader, postForm, esc, csrfField } = require('../views');
const { asyncRoute, runAction } = require('../http');

const router = express.Router();
const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 15, standardHeaders: 'draft-7', legacyHeaders: false });

const GENERIC_LOGIN_ERROR = 'ایمیل یا رمز عبور درست نیست.';

router.get('/login', (req, res) => {
  if (!state.config) return res.redirect('/install');
  if (req.user) return res.redirect('/');
  const notice = req.query.installed === '1' ? 'نصب کامل شد؛ اکنون وارد شوید.' : '';
  const error = req.query.error === '1' ? GENERIC_LOGIN_ERROR : '';
  return sendPage(req, res, {
    title: 'ورود',
    body: `<section class="auth-card">
      <div class="auth-brand"><span class="brand-mark">ر</span><div><strong>روان‌سنج</strong><small>سامانه ارزیابی روان‌شناختی</small></div></div>
      ${pageHeader({ title: 'ورود به پنل', subtitle: 'برای ادامه با ایمیل و رمز عبور حساب خود وارد شوید.' })}
      ${notice ? `<div class="alert alert-success" role="status"><span>${esc(notice)}</span></div>` : ''}
      ${error ? `<div class="alert alert-error" role="alert"><span>${esc(error)}</span></div>` : ''}
      <form method="post" action="/login" class="stack">${csrfField(csrfToken(req))}
        ${field({ name: 'email', label: 'ایمیل', type: 'email', required: true, autocomplete: 'username', dir: 'ltr' })}
        ${field({ name: 'password', label: 'رمز عبور', type: 'password', required: true, autocomplete: 'current-password' })}
        <div class="form-actions">${button('ورود امن')}</div>
      </form>
    </section>`,
  });
});

router.post('/login', loginLimiter, asyncRoute(async (req, res) => {
  if (!state.pool) return res.redirect('/install');
  const email = normalizeEmail(req.body.email);
  const password = String(req.body.password || '');
  const [rows] = await state.pool.execute(
    `SELECT u.id, u.password_hash, u.active, u.role, u.tenant_id, t.active AS tenant_active
     FROM users u LEFT JOIN tenants t ON t.id = u.tenant_id WHERE u.email = ? LIMIT 1`,
    [email]
  );
  const user = rows[0];
  const passwordOk = await verifyPassword(password, user ? user.password_hash : null);
  const allowed = user && user.active && (user.role === 'superadmin' || user.tenant_active);
  if (!user || !passwordOk || !allowed) {
    if (user) await audit(state.pool, { tenantId: user.tenant_id, userId: user.id, action: 'login.failed', entityType: 'user', entityId: user.id });
    return res.redirect('/login?error=1');
  }
  req.session.regenerate(async err => {
    if (err) return res.redirect('/login?error=1');
    req.session.userId = user.id;
    try {
      await state.pool.execute('UPDATE users SET last_login_at = UTC_TIMESTAMP() WHERE id = ?', [user.id]);
      await audit(state.pool, { tenantId: user.tenant_id, userId: user.id, action: 'login.success', entityType: 'user', entityId: user.id });
    } catch (e) {
      console.error('Login bookkeeping failed:', e.code || e.message);
    }
    req.session.save(() => res.redirect('/'));
  });
}));

router.post('/logout', (req, res) => {
  req.session.destroy(() => res.redirect('/login'));
});

router.get('/account', requireUser, (req, res) => {
  const body = `${pageHeader({ eyebrow: 'تنظیمات', title: 'حساب کاربری', subtitle: `${req.user.name} · ${req.user.email}` })}
    <section class="panel panel-narrow">
      <h2>تغییر رمز عبور</h2>
      ${postForm('/account/password', `
        ${field({ name: 'current_password', label: 'رمز فعلی', type: 'password', required: true, autocomplete: 'current-password' })}
        ${field({ name: 'new_password', label: 'رمز جدید', type: 'password', required: true, autocomplete: 'new-password', hint: 'حداقل ۱۲ نویسه.' })}
        <div class="form-actions">${button('ذخیرهٔ رمز جدید')}</div>`, { csrf: csrfToken(req), className: 'stack' })}
    </section>`;
  return sendPage(req, res, { title: 'حساب کاربری', body });
});

router.post('/account/password', requireUser, asyncRoute(async (req, res) => {
  const pass = validPassword(req.body.new_password);
  if (pass.error) {
    setFlash(req, 'error', pass.error);
    return res.redirect('/account');
  }
  return runAction(req, res, () => changeOwnPassword(state.pool, {
    userId: req.user.id,
    currentPassword: String(req.body.current_password || ''),
    newPassword: pass.value,
  }), { success: 'رمز عبور با موفقیت تغییر کرد.', failRedirect: '/account', successRedirect: '/account' });
}));

module.exports = { router };
