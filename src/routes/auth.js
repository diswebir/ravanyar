'use strict';
const express = require('express');
const bcrypt = require('bcryptjs');
const security = require('../security');
const accounts = require('../services/accounts');
const { audit } = require('../services/audit');
const db = require('../db');
const { sendPage, sendStaff, wrap, flash, failBack } = require('../http');
const { loginPage } = require('../views/public');
const { accountPage } = require('../views/center');
const { dashboardFor } = require('../navigation');
const { requireUser } = require('../middleware/auth');

// هش ساختگی برای یکسان‌سازی زمان پاسخ وقتی ایمیل وجود ندارد
const DUMMY_HASH = bcrypt.hashSync('ravansanj-dummy-password', 12);

module.exports = function authRoutes() {
  const router = express.Router();

  router.get('/login', (req, res) => {
    if (req.user) return res.redirect(303, dashboardFor(req.user));
    return sendPage(req, res, { title: 'ورود', content: loginPage({ csrf: security.csrfToken(req) }), mode: 'public' });
  });

  router.post('/login', security.limiters.login, wrap(async (req, res) => {
    const email = security.clean(req.body.email, 190).toLowerCase();
    const password = String(req.body.password || '').slice(0, 200);
    const user = security.isEmail(email) ? await accounts.findUserByEmail(email) : null;
    const ok = await bcrypt.compare(password, user ? user.password_hash : DUMMY_HASH);
    if (!user || !ok || !user.is_active) {
      await audit({ action: 'login.failed', detail: email.slice(0, 60), ip: req.ip });
      return sendPage(req, res, {
        status: 401,
        title: 'ورود',
        content: loginPage({ csrf: security.csrfToken(req), errorText: 'ایمیل یا رمز عبور درست نیست.' }),
        mode: 'public',
      });
    }
    req.session.regenerate(async (err) => {
      if (err) return sendPage(req, res, { status: 500, title: 'خطا', content: '<section class="card">خطا در ایجاد نشست.</section>', mode: 'public' });
      req.session.uid = user.id;
      req.session.loginAt = Date.now();
      req.session.csrf = security.randomToken(32);
      req.session.save(async () => {
        await db.query('UPDATE users SET last_login_at = ? WHERE id = ?', [new Date(), user.id]).catch(() => {});
        await audit({ centerId: user.center_id, userId: user.id, action: 'login', ip: req.ip });
        res.redirect(303, dashboardFor(user));
      });
    });
  }));

  router.post('/logout', (req, res) => {
    req.session.destroy(() => res.redirect(303, '/login'));
  });

  router.get('/account', requireUser, (req, res) => sendStaff(req, res, {
    title: 'حساب کاربری',
    content: accountPage({ csrf: security.csrfToken(req), user: req.user }),
    activePath: '/account',
  }));

  router.post('/account/password', requireUser, wrap(async (req, res) => {
    try {
      await accounts.changeOwnPassword(req.user.id, req.body.current, req.body.next);
      await audit({ centerId: req.user.center_id, userId: req.user.id, action: 'password.change' });
      flash(req, 'success', 'رمز عبور با موفقیت تغییر کرد.');
      return res.redirect(303, '/account');
    } catch (err) {
      return failBack(req, res, '/account', err);
    }
  }));

  return router;
};

