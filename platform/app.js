/**
 * app.js — تنظیمات Express (بدون استارت سرور؛ server.js استارت می‌زند)
 */
'use strict';

const path = require('path');
const crypto = require('crypto');
const express = require('express');
const session = require('express-session');

const config = require('./src/config');
const { isInstalled } = require('./src/config');

const app = express();

/* ===== نمایش ===== */
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'src', 'views'));
app.set('trust proxy', 1);

/* ===== میان‌افزارها ===== */
app.use(express.urlencoded({ extended: true, limit: '1mb' }));
app.use(express.json({ limit: '1mb' }));
app.use(express.static(path.join(__dirname, 'src', 'public'), { maxAge: '7d' }));

/* ===== متغیرهای عمومی قالب (قبل از همه تا در خطاها هم در دسترس باشد) ===== */
app.use((req, res, next) => {
  res.locals.siteName = config.siteName || 'NEOSAAS';
  res.locals.installed = isInstalled();
  next();
});

/* ===== نشست (MysqlStore فقط بعد از نصب) ===== */
function buildSessionMiddleware() {
  // قبل از نصب، APP_SECRET خالی است → یک موقت تولید می‌کنیم
  const secret = config.appSecret || crypto.randomBytes(32).toString('hex');
  const base = {
    secret,
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      sameSite: 'lax',
      secure: config.nodeEnv === 'production',
      maxAge: config.sessionTtl,
    },
    name: 'neosaas.sid',
  };
  // MysqlStore همیشه متصل است؛ قبل از نصب به‌آرامی خطا را نادیده می‌گیرد
  // و بعد از نصب (با اعمال اطلاعات دیتابیس) بدون ری‌استارت کار می‌کند
  try {
    const MysqlStore = require('./src/db/sessionStore');
    base.store = new MysqlStore();
  } catch (e) {
    console.error('session store fallback to memory:', e.message);
  }
  return session(base);
}
app.use(buildSessionMiddleware());

/* ===== کاربر واردشده در قالب‌ها ===== */
app.use((req, res, next) => {
  res.locals.user = (req.session && req.session.user) || null;
  next();
});

/* ===== مسیرها ===== */
app.use('/install', require('./src/routes/install'));
app.use('/auth', require('./src/routes/auth'));

// محافظ: اگر نصب نشده، همه چیز به نصب هدایت شود
app.use((req, res, next) => {
  if (!isInstalled() && !req.path.startsWith('/install') && !req.path.startsWith('/auth')) {
    return res.redirect('/install');
  }
  next();
});

app.use('/admin', require('./src/routes/admin'));
app.use('/center', require('./src/routes/center'));
app.use('/exam', require('./src/routes/patient'));
app.use('/analytics', require('./src/routes/analytics'));

/* ===== خانه ===== */
app.get('/', async (req, res) => {
  if (req.session.user) {
    const role = req.session.user.role;
    if (role === 'super_admin') return res.redirect('/admin');
    return res.redirect('/center');
  }
  return res.redirect('/auth/login');
});

/* ===== 404 ===== */
app.use((req, res) => {
  res.status(404).render('error', { title: 'یافت نشد', message: 'صفحه مورد نظر یافت نشد.' });
});

/* ===== مدیریت خطا ===== */
app.use((err, req, res, _next) => {
  console.error(err);
  res.status(500).render('error', { title: 'خطا', message: 'خطای داخلی سرور.' });
});

module.exports = app;
