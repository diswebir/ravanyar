/**
 * server.js — نقطه ورود سرور (برای cPanel Node.js App)
 * سازگار با Application Manager در cPanel — بدون نیاز به SSH
 */
'use strict';

const app = require('./app');
const config = require('./src/config');
const { isInstalled } = require('./src/config');

const PORT = config.port;

const server = app.listen(PORT, '0.0.0.0', () => {
  console.log(`[NEOSAAS] سرور در حال اجرا روی پورت ${PORT}`);
  console.log(`[NEOSAAS] وضعیت نصب: ${isInstalled() ? 'نصب شده' : 'نصب نشده — به /install بروید'}`);
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`[NEOSAAS] پورت ${PORT} قبلاً اشغال است. در فایل .env مقدار PORT را تغییر دهید.`);
    process.exit(1);
  }
  throw err;
});

// خاموش‌شدن آرام
function shutdown() {
  console.log('[NEOSAAS] در حال خاموش شدن...');
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 5000).unref();
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
