'use strict';
const express = require('express');
const db = require('../db');
const { checkCsrf, hashPassword, verifyPassword, passwordError } = require('../security');
const { flash } = require('../middleware-utils');
const { audit } = require('../audit');

const router = express.Router();
router.use((req, res, next) => {
  if (!req.user) return res.redirect('/login');
  next();
});

router.get('/', (req, res) => {
  res.render('account', { title: 'حساب کاربری' });
});

router.post('/password', checkCsrf, async (req, res, next) => {
  try {
    const u = await db.one('SELECT password_hash FROM users WHERE id = ?', [req.user.id]);
    const b = req.body;
    if (!verifyPassword(b.current, u.password_hash)) {
      flash(req, 'error', 'رمز فعلی درست نیست.');
    } else if (b.password !== b.password2) {
      flash(req, 'error', 'تکرار رمز جدید با رمز جدید یکسان نیست.');
    } else if (passwordError(b.password)) {
      flash(req, 'error', passwordError(b.password));
    } else {
      await db.query('UPDATE users SET password_hash = ? WHERE id = ?', [hashPassword(b.password), req.user.id]);
      await audit(req, 'account.password');
      flash(req, 'ok', 'رمز عبور با موفقیت تغییر کرد.');
    }
    res.redirect('/account');
  } catch (e) {
    next(e);
  }
});

module.exports = router;
