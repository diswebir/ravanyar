'use strict';
/**
 * scripts/diagnose.js — بررسی سلامت سامانه از خط فرمان (بدون نیاز به ورود به پنل).
 * همان بررسی‌های پنل سوپر → «عیب‌یابی» را اجرا می‌کند (server/services/diagnose.js).
 *   کد خروج: 0 = سالم | 1 = هشدار | 2 = خطای بحرانی
 * اجرا: npm run diagnose
 */
const diagnose = require('../server/services/diagnose');

const L = { ok: '✅', warn: '⚠️ ', err: '❌' };

(async () => {
  const r = await diagnose.run();
  console.log('\n═══ رازی — گزارش عیب‌یابی ═══\n');
  for (const lv of ['err', 'warn', 'ok']) {
    for (const x of r.checks.filter((k) => k.level === lv)) {
      const pad = ' '.repeat(Math.max(1, 24 - [...x.name].length));
      console.log('  ' + L[lv] + ' ' + x.name + pad + ' ' + x.value);
    }
  }
  const s = r.summary;
  console.log('\n═══ نتیجه: ' + (s.errors ? s.errors + ' خطا' : 'بدون خطا') + (s.warn ? ' | ' + s.warn + ' هشدار' : '') +
    ' | ' + s.ok + ' بررسی سالم ═══\n');
  process.exit(s.level);
})().catch((e) => { console.error('[diagnose] خطای غیرمنتظره: ' + (e && e.stack || e)); process.exit(2); });
