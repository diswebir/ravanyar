'use strict';

const express = require('express');
const fs = require('fs');
const { rateLimit } = require('express-rate-limit');
const state = require('../state');
const config = require('../config');
const { createPool, migrate, withTransaction } = require('../db');
const { connectDatabase } = require('../bootstrap');
const { hashPassword, csrfToken } = require('../auth');
const { safeEqual, validateDatabaseIdentifier } = require('../../lib/security');
const { cleanText, validEmail, validPassword, requiredText, normalizeEmail, isAllowedPublicUrl } = require('../../lib/validation');
const { DEFAULT_PLAN_NAME, DEFAULT_PLAN_LIMIT } = require('../services/centers');
const { audit } = require('../services/audit');
const { sendPage } = require('../render');
const { field, button, pageHeader, esc: escHtml, csrfField } = require('../views');
const { asyncRoute } = require('../http');

const router = express.Router();
const installLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 6, standardHeaders: 'draft-7', legacyHeaders: false });

function installForm(req, values = {}, error = '') {
  const v = name => values[name] ?? '';
  return `<section class="install-card">
    ${pageHeader({ eyebrow: 'راه‌اندازی یک‌باره', title: 'نصب روان‌سنج', subtitle: 'اطلاعات MySQL را از بخش MySQL Databases در cPanel وارد کنید. این مرحله جدول‌ها و حساب‌های اولیه را می‌سازد و فقط یک بار اجرا می‌شود.' })}
    ${error ? `<div class="alert alert-error" role="alert"><span>${escHtml(error)}</span></div>` : ''}
    <form method="post" action="/install" class="form-grid">${csrfField(csrfToken(req))}
      <h2 class="form-section">۱. کلید نصب و نشانی</h2>
      ${field({ name: 'setup_key', label: 'کلید یک‌بارمصرف نصب', type: 'password', required: true, autocomplete: 'off', hint: 'این مقدار را از فایل storage/install.key در File Manager کپی کنید. هرگز آن را با دیگران به اشتراک نگذارید.' })}
      ${field({ name: 'public_url', label: 'نشانی اصلی سامانه', type: 'url', required: true, value: v('public_url'), placeholder: 'https://assessment.example.com', dir: 'ltr', hint: 'نشانی کامل دامنه‌ای که برنامه روی آن اجرا می‌شود؛ لینک‌های دعوت از همین نشانی ساخته می‌شوند.' })}
      <h2 class="form-section">۲. اتصال به پایگاه‌داده MySQL</h2>
      ${field({ name: 'db_host', label: 'میزبان دیتابیس', required: true, value: v('db_host') || 'localhost', dir: 'ltr' })}
      ${field({ name: 'db_port', label: 'پورت', type: 'number', required: true, value: v('db_port') || '3306', min: 1, max: 65535, dir: 'ltr' })}
      ${field({ name: 'db_name', label: 'نام دیتابیس', required: true, value: v('db_name'), dir: 'ltr', hint: 'دیتابیس باید از قبل در cPanel ساخته شده و خالی باشد.' })}
      ${field({ name: 'db_user', label: 'نام کاربری دیتابیس', required: true, value: v('db_user'), dir: 'ltr' })}
      ${field({ name: 'db_password', label: 'رمز دیتابیس', type: 'password', required: true, autocomplete: 'new-password', dir: 'ltr' })}
      <h2 class="form-section">۳. مرکز اول و مدیر آن</h2>
      ${field({ name: 'center_name', label: 'نام مرکز', required: true, value: v('center_name'), maxlength: 160 })}
      ${field({ name: 'admin_name', label: 'نام مدیر مرکز', required: true, value: v('admin_name'), maxlength: 160 })}
      ${field({ name: 'admin_email', label: 'ایمیل مدیر مرکز', type: 'email', required: true, value: v('admin_email'), dir: 'ltr', autocomplete: 'username' })}
      ${field({ name: 'admin_password', label: 'رمز مدیر مرکز', type: 'password', required: true, autocomplete: 'new-password', hint: 'حداقل ۱۲ نویسه.' })}
      <h2 class="form-section">۴. مدیر سامانه (مالک پلتفرم)</h2>
      ${field({ name: 'platform_name', label: 'نام مدیر سامانه', required: true, value: v('platform_name'), maxlength: 160 })}
      ${field({ name: 'platform_email', label: 'ایمیل مدیر سامانه', type: 'email', required: true, value: v('platform_email'), dir: 'ltr', autocomplete: 'off' })}
      ${field({ name: 'platform_password', label: 'رمز مدیر سامانه', type: 'password', required: true, autocomplete: 'new-password', hint: 'حداقل ۱۲ نویسه؛ متفاوت از رمز مدیر مرکز.' })}
      <div class="form-actions">${button('نصب و ساخت حساب‌ها')}</div>
    </form>
  </section>`;
}

router.get('/install', (req, res) => {
  if (state.config) return res.redirect('/login');
  if (fs.existsSync(config.paths.config)) {
    return sendPage(req, res, {
      status: 503,
      title: 'نیاز به بررسی اتصال',
      body: `<section class="install-card"><h1>پیکربندی موجود است</h1><p class="lead">فایل تنظیمات نصب‌شده پیدا شد، اما برنامه نتوانست به دیتابیس وصل شود. برای جلوگیری از نصب تکراری، ویزارد دوباره اجرا نمی‌شود.</p><div class="alert alert-info"><span>وضعیت MySQL در cPanel، مجوز کاربر دیتابیس و فایل storage/config.json را بررسی کنید. فایل تنظیمات را حذف نکنید مگر پس از پشتیبان‌گیری.</span></div></section>`,
    });
  }
  return sendPage(req, res, { title: 'نصب', body: installForm(req, {}, '') });
});

router.post('/install', installLimiter, asyncRoute(async (req, res) => {
  if (state.config) return res.redirect('/login');
  const body = req.body || {};
  const keep = {
    public_url: cleanText(body.public_url, 300),
    db_host: cleanText(body.db_host, 255),
    db_port: cleanText(body.db_port, 6),
    db_name: cleanText(body.db_name, 64),
    db_user: cleanText(body.db_user, 64),
    center_name: cleanText(body.center_name, 160),
    admin_name: cleanText(body.admin_name, 160),
    admin_email: normalizeEmail(body.admin_email),
    platform_name: cleanText(body.platform_name, 160),
    platform_email: normalizeEmail(body.platform_email),
  };
  const fail = msg => sendPage(req, res, { status: 400, title: 'نصب', body: installForm(req, keep, msg) });

  const expectedKey = config.readInstallKey();
  if (!expectedKey) return fail('کلید نصب پیدا نشد. اگر سامانه قبلاً نصب شده، وارد شوید.');
  if (!safeEqual(String(body.setup_key || ''), expectedKey)) return fail('کلید نصب نامعتبر است.');

  const publicUrl = cleanText(body.public_url, 300).replace(/\/+$/, '');
  if (!isAllowedPublicUrl(publicUrl)) return fail('نشانی سامانه باید با https:// شروع شود (یا برای آزمایش محلی http://localhost).');

  const dbHost = cleanText(body.db_host, 255);
  const dbPort = Number(cleanText(body.db_port, 6) || 3306);
  const dbName = cleanText(body.db_name, 64);
  const dbUser = cleanText(body.db_user, 64);
  const dbPassword = String(body.db_password || '');
  if (!dbHost || !dbUser || !dbName) return fail('میزبان، نام کاربری و نام دیتابیس را کامل کنید.');
  if (!validateDatabaseIdentifier(dbName)) return fail('نام دیتابیس فقط می‌تواند شامل حروف انگلیسی، عدد و _ و - باشد.');
  if (!Number.isInteger(dbPort) || dbPort < 1 || dbPort > 65535) return fail('پورت دیتابیس معتبر نیست.');

  const center = requiredText(body.center_name, { label: 'نام مرکز' });
  const adminName = requiredText(body.admin_name, { label: 'نام مدیر مرکز' });
  const adminEmail = validEmail(body.admin_email);
  const adminPass = validPassword(body.admin_password, 'رمز مدیر مرکز');
  const platformName = requiredText(body.platform_name, { label: 'نام مدیر سامانه' });
  const platformEmail = validEmail(body.platform_email);
  const platformPass = validPassword(body.platform_password, 'رمز مدیر سامانه');
  for (const r of [center, adminName, adminEmail, adminPass, platformName, platformEmail, platformPass]) {
    if (r.error) return fail(r.error);
  }
  if (adminEmail.value === platformEmail.value) return fail('ایمیل مدیر سامانه و مدیر مرکز باید متفاوت باشند.');

  const dbConfig = { host: dbHost, port: dbPort, database: dbName, user: dbUser, password: dbPassword };
  let pool;
  try {
    pool = await createPool(dbConfig);
    await migrate(pool);
    const [existing] = await pool.execute('SELECT COUNT(*) AS n FROM users');
    if (Number(existing[0].n) > 0) return fail('دیتابیس خالی نیست. برای نصب، یک دیتابیس خالی انتخاب کنید.');

    const platformHash = await hashPassword(platformPass.value);
    const adminHash = await hashPassword(adminPass.value);
    await withTransaction(pool, async conn => {
      const [t] = await conn.execute('INSERT INTO tenants (name) VALUES (?)', [center.value]);
      await conn.execute(
        'INSERT INTO users (tenant_id, name, email, password_hash, role) VALUES (NULL, ?, ?, ?, ?)',
        [platformName.value, platformEmail.value, platformHash, 'superadmin']
      );
      await conn.execute(
        'INSERT INTO users (tenant_id, name, email, password_hash, role) VALUES (?, ?, ?, ?, ?)',
        [t.insertId, adminName.value, adminEmail.value, adminHash, 'admin']
      );
      await conn.execute(
        'INSERT INTO plans (tenant_id, name, completed_test_limit) VALUES (?, ?, ?)',
        [t.insertId, DEFAULT_PLAN_NAME, DEFAULT_PLAN_LIMIT]
      );
      await audit(conn, { tenantId: t.insertId, action: 'system.installed', entityType: 'tenant', entityId: t.insertId });
    });
    await pool.end().catch(() => {});
    pool = null;

    const cfg = { version: 1, publicUrl, db: dbConfig, installedAt: new Date().toISOString() };
    if (fs.existsSync(config.paths.config)) return fail('فایل تنظیمات از قبل وجود دارد. نصب دوباره انجام نشد.');
    config.saveConfig(cfg);
    await connectDatabase(cfg, state.store);
    config.removeInstallKey();
    // The session moved to MySQL, so the notice travels in the URL instead of a session flash.
    return res.redirect('/login?installed=1');
  } catch (err) {
    if (pool) await pool.end().catch(() => {});
    console.error('Installation failed:', err.code || err.message);
    return fail('نصب انجام نشد. اتصال دیتابیس و مجوزهای کاربر را بررسی کنید و دوباره تلاش کنید.');
  }
}));

module.exports = router;
