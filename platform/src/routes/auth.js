/**
 * auth.js — ورود/خروج کاربران (ابرمدیر و کاربران مراکز)
 */
'use strict';

const express = require('express');
const bcrypt = require('bcryptjs');
const { body, validationResult } = require('express-validator');

const { query, queryOne } = require('../db/pool');
const { isInstalled } = require('../config');

const router = express.Router();

function render(res, view, data) {
  res.render(view, Object.assign({ layout: false, installed: isInstalled() }, data));
}

/* ===== محافظت از حملات بروت‌فورس (محدودیت نرخ در حافظه) ===== */
const loginAttempts = new Map(); // key: email|ip → { count, last, lockedUntil }
const MAX_ATTEMPTS = 5;
const WINDOW_MS = 10 * 60 * 1000; // ۱۰ دقیقه
const LOCK_MS = 10 * 60 * 1000; // ۱۰ دقیقه قفل بعد از رد شدن

function attemptKey(req, email) {
  return (email || '') + '|' + (req.ip || req.connection.remoteAddress || '?');
}

function isLocked(req, email) {
  const rec = loginAttempts.get(attemptKey(req, email));
  if (!rec) return false;
  if (rec.lockedUntil && rec.lockedUntil > Date.now()) return true;
  if (Date.now() - rec.last > WINDOW_MS) { loginAttempts.delete(attemptKey(req, email)); return false; }
  return false;
}

function recordFailure(req, email) {
  const key = attemptKey(req, email);
  const rec = loginAttempts.get(key) || { count: 0, last: 0, lockedUntil: 0 };
  rec.count += 1;
  rec.last = Date.now();
  if (rec.count >= MAX_ATTEMPTS) rec.lockedUntil = Date.now() + LOCK_MS;
  loginAttempts.set(key, rec);
}

function clearAttempts(req, email) {
  loginAttempts.delete(attemptKey(req, email));
}

router.get('/login', (req, res) => {
  if (req.session.user) return res.redirect('/');
  render(res, 'auth/login', {
    error: null,
    next: req.query.next || '/',
    installed: req.query.installed === '1',
  });
});

router.post(
  '/login',
  [
    body('email').isEmail().withMessage('ایمیل معتبر نیست.').normalizeEmail(),
    body('password').isLength({ min: 1 }).withMessage('رمز عبور الزامی است.'),
  ],
  async (req, res) => {
    const errors = validationResult(req);
    const next = req.body.next || '/';
    if (!errors.isEmpty()) {
      return render(res, 'auth/login', { error: errors.array()[0].msg, next, installed: false });
    }
    // بررسی قفل موقت
    if (isLocked(req, req.body.email)) {
      return render(res, 'auth/login', { error: 'تعداد تلاش‌های ناموفق زیاد است. لطفاً ۱۰ دقیقه دیگر دوباره تلاش کنید.', next, installed: false });
    }
    try {
      const user = await queryOne(`SELECT * FROM users WHERE email = ? AND is_active = 1`, [req.body.email]);
      if (!user || !(await bcrypt.compare(req.body.password, user.password_hash))) {
        recordFailure(req, req.body.email);
        return render(res, 'auth/login', { error: 'ایمیل یا رمز عبور نادرست است.', next, installed: false });
      }
      clearAttempts(req, req.body.email);
      // بررسی انقضای بسته مرکز (در صورت نیاز)
      req.session.regenerate((err) => {
        if (err) {
          return render(res, 'auth/login', { error: 'خطای نشست. دوباره تلاش کنید.', next, installed: false });
        }
        req.session.user = {
          id: user.id,
          name: user.name,
          email: user.email,
          role: user.role,
          center_id: user.center_id || null,
        };
        req.session.save(() => {
          res.redirect(next.startsWith('/') ? next : '/');
        });
      });
    } catch (e) {
      console.error('login error:', e);
      render(res, 'auth/login', { error: 'خطای داخلی. دوباره تلاش کنید.', next, installed: false });
    }
  }
);

router.post('/logout', (req, res) => {
  req.session.destroy(() => {
    res.redirect('/auth/login');
  });
});

module.exports = router;
