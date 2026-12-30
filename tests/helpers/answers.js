'use strict';
/** کمکی تست: پاسخ دادن به کل طرح تطبیقی با یک سیاست پاسخ‌دهی. */
const adaptive = require('../../src/engine/adaptive');

/**
 * pick(itemId, plan) مقدار ۱..۵ را برمی‌گرداند. stepMs زمان پاسخ شبیه‌سازی‌شده است.
 * حداکثر ۴۰۰ گام برای جلوگیری از حلقه‌ی بی‌پایان.
 */
function answerAll(plan, pick, { stepMs = 2500 } = {}) {
  let guard = 0;
  while (!adaptive.isComplete(plan)) {
    const id = adaptive.serveNext(plan);
    if (!id) break;
    const value = pick(id, plan);
    adaptive.submitAnswer(plan, { itemId: id, value, now: plan.current.servedAt + stepMs });
    if (++guard > 400) throw new Error('answerAll: حلقه‌ی بی‌پایان');
  }
  return plan;
}

/** ترتیب پاسخ‌ها بر اساس seq (شناسه‌ی آیتم‌ها). */
function answeredSequence(plan) {
  return Object.entries(plan.answers).sort((a, b) => a[1].seq - b[1].seq).map(([id]) => id);
}

module.exports = { answerAll, answeredSequence };
