'use strict';
// نقطه ورود برای cPanel (Setup Node.js App) و اجرای محلی.
const { createApp, bootDb } = require('./src/app');

(async () => {
  try {
    await bootDb();
  } catch (err) {
    console.error('[ravan-clinic] Database boot warning:', err && err.message ? err.message : err);
  }
  const app = createApp();
  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`[ravan-clinic] Listening on http://127.0.0.1:${port}`);
  });
})();
