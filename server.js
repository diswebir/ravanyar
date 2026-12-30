'use strict';
/**
 * نقطه‌ی ورود برنامه. روی cPanel (Setup Node.js App) همین فایل اجرا می‌شود.
 */
const { createApp } = require('./src/app');

const port = Number(process.env.PORT) || 3000;

createApp({ rootDir: __dirname })
  .then((app) => {
    app.listen(port, '0.0.0.0', () => {
      console.log(`روان‌سنج روی پورت ${port} اجرا شد.`);
    });
  })
  .catch((err) => {
    console.error('خطای راه‌اندازی:', err);
    process.exit(1);
  });
