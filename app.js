'use strict';
/**
 * app.js — نقطه ورود استارت‌اپ برای cPanel / Passenger و اجرای محلی.
 * cPanel معمولاً فایلی به نام app.js را در ریشه اپ به‌عنوان startup file اجرا می‌کند.
 * (ماژول server/xses خودش روشن نمی‌شود تا بتوان در تست‌ها روی پورت دلخواه boot کرد.)
 */
const { boot } = require('./server');

boot().catch((e) => {
  /* eslint-disable no-console */
  console.error('استارت سامانه ناموفق بود:', e.message);
  if (e.code === 'EADDRINUSE') console.error('راهنما: پورت مشغول است. با PORT=… مقدار دیگری بدهید.');
  if (e.code === 'ECONNREFUSED' || /Access denied|ER_ACCESS/i.test(e.message)) {
    console.error('راهنما: تنظیمات MySQL را در data/config.json یا ویزارد /install بررسی کنید.');
  }
  process.exit(1);
});
