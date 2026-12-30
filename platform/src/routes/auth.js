/**
 * auth.js — ورود و خروج (با محدودیت تلاش، بررسی حساب و جلوگیری از open-redirect)
 */
'use strict';

const express = require('express');
const bcrypt = require('bcryptjs');
const { body, validationResult } = require('express-validator');

const { queryOne } = require('../db/pool');
const { isInstalled } = require('../config');

const router = express.Router();

/* ===== محدودیت تلاش ورود (در حافظه، با سقف اندازه) ===== */
const MAX_ATTEMPTS = 5;
const WINDOW_MS = 10 * 60 * 1000;
const LOCK_MS = 10 * 60 * 1000;
const MAX_KEYS = 5000;
const attempts = new Map(); // key → { count, last, lockedUntil }

function attemptKey(req, email) {
  return `${String(email || '').toLowerCase()}|${req.ip || '?'}`;
}

function pruneAttempts() {
  if (attempts.size <= MAX_KEYS) return;
  const now = Date.now();
  for (const [k, rec] of attempts) {
    if (rec.lockedUntil < now && now - rec.last > WINDOW_MS) attempts.delete(k);
  }
}

function isLocked(req, email) {
  const rec = attempts.get(attemptKey(req, email));
  return !!(rec && rec.lockedUntil > Date.now());
}

function recordFailure(req, email) {
  const key = attemptKey(req, email);
  const now = Date.now();
  let rec = attempts.get(key);
  if (!rec || now - rec.last > WINDOW_MS) rec = { count: 0, last: now, lockedUntil: 0 };
  rec.count += 1;
  rec.last = now;
  if (rec.count >= MAX_ATTEMPTS) rec.lockedUntil = now + LOCK_MS;
  attempts.set(key, rec);
  pruneAttempts();
}

function clearAttempts(req, email) {
  attempts.delete(attemptKey(req, email));
}

/** فقط مسیرهای داخلی سایت؛ `//host` و `/\host` رد می‌شوند */
function safeNext(value) {
  if (typeof value !== 'string') return '/';
  if (!value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) return '/';
  return value;
}

function renderLogin(res, data) {
  res.render('auth/login', Object.assign({
    title: 'ورود', error: null, notice: null, next: '/', installed: isInstalled(), email: '',
  }, data));
}

router.get('/login', (req, res) => {
  if (req.session.user) return res.redirect('/');
  let notice = null;
  if (req.query.installed === '1') notice = 'نصب با موفقیت انجام شد. اکنون وارد شوید.';
  if (req.query.reason === 'inactive') notice = 'دسترسی حساب شما غیرفعال شده است. با مدیر سیستم تماس بگیرید.';
  if (req.query.reason === 'logout') notice = 'با موفقیت خارج شدید.';
  renderLogin(res, { notice, next: safeNext(req.query.next), installed: false });
});

router.post(
  '/login',
  [
    body('email').trim().isEmail().withMessage('ایمیل معتبر نیست.').normalizeEmail(),
    body('password').isLength({ min: 1 }).withMessage('رمز عبور را وارد کنید.'),
  ],
  async (req, res) => {
    const next = safeNext(req.body.next);
    const errors = validationResult(req);
    const email = String(req.body.email || '');
    if (!errors.isEmpty()) {
      return renderLogin(res, { error: errors.array()[0].msg, next, email });
    }
    if (isLocked(req, email)) {
      return renderLogin(res, {
        error: 'تعداد تلاش‌های ناموفق زیاد بوده است. ۱۰ دقیقه بعد دوباره تلاش کنید.',
        next,
        email,
      });
    }
    try {
      const user = await queryOne('SELECT * FROM users WHERE email = ?', [email]);
      const passOk = user && (await bcrypt.compare(req.body.password || '', user.password_hash));
      if (!passOk) {
        recordFailure(req, email);
        return renderLogin(res, { error: 'ایمیل یا رمز عبور نادرست است.', next, email });
      }
      if (!user.is_active) {
        return renderLogin(res, { error: 'این حساب غیرفعال است. با مدیر سیستم تماس بگیرید.', next, email });
      }
      if (user.center_id) {
        const center = await queryOne('SELECT is_active FROM centers WHERE id = ?', [user.center_id]);
        if (!center || !center.is_active) {
          return renderLogin(res, { error: 'مرکز شما غیرفعال است. با مدیر سیستم تماس بگیرید.', next, email });
        }
      }
      clearAttempts(req, email);
      req.session.regenerate((err) => {
        if (err) {
          console.error('session regenerate:', err);
          return renderLogin(res, { error: 'خطای نشست. دوباره تلاش کنید.', next, email });
        }
        req.session.user = {
          id: user.id,
          name: user.name,
          email: user.email,
          role: user.role,
          center_id: user.center_id || null,
        };
        return req.session.save(() => res.redirect(next));
      });
    } catch (e) {
      console.error('login error:', e);
      return renderLogin(res, { error: 'خطای داخلی. دوباره تلاش کنید.', next, email });
    }
  }
);

router.post('/logout', (req, res) => {
  req.session.destroy(() => res.redirect('/auth/login?reason=logout'));
});

module.exports = router;
module.exports.safeNext = safeNext;
