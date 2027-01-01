'use strict';

const PROCTOR_RULES = {
  visibility_hidden: { severity: 'warn', weight: 4, label: 'خروج از تب آزمون' },
  window_blur: { severity: 'info', weight: 1, label: 'از دست دادن فوکوس پنجره' },
  fullscreen_exit: { severity: 'warn', weight: 3, label: 'خروج از حالت تمام‌صفحه' },
  copy_attempt: { severity: 'warn', weight: 3, label: 'تلاش برای کپی متن' },
  cut_attempt: { severity: 'warn', weight: 3, label: 'تلاش برای برش متن' },
  paste_attempt: { severity: 'info', weight: 1, label: 'تلاش برای چسباندن متن' },
  context_menu: { severity: 'info', weight: 1, label: 'کلیک راست روی صفحه' },
  devtools_shortcut: { severity: 'critical', weight: 6, label: 'کلید میانبر ابزار توسعه‌دهنده' },
  devtools_resize: { severity: 'warn', weight: 4, label: 'تغییر مشکوک ابعاد پنجره' },
  multi_tab: { severity: 'critical', weight: 8, label: 'باز کردن همزمان در تب دیگر' },
  idle_gap: { severity: 'info', weight: 1, label: 'توقف طولانی روی یک سؤال' },
  rapid_answer: { severity: 'warn', weight: 2, label: 'پاسخ بسیار سریع' },
  answer_revised: { severity: 'info', weight: 0, label: 'بازنگری و تغییر پاسخ قبلی' },
};

const VALID_TYPES = new Set(Object.keys(PROCTOR_RULES));

function classifyEvent(type) {
  const key = String(type || '').trim();
  if (!VALID_TYPES.has(key)) return null;
  return { type: key, ...PROCTOR_RULES[key] };
}

function summarizeEvents(events) {
  const counts = {};
  let totalWeight = 0;
  let criticalCount = 0;
  for (const ev of events || []) {
    const rule = PROCTOR_RULES[ev.event_type];
    if (!rule) continue;
    counts[ev.event_type] = (counts[ev.event_type] || 0) + 1;
    // سقف وزنی برای هر نوع رویداد تا یک تغییر تصادفی پنجره گزارش را منفجر نکند
    const cap = rule.severity === 'info' ? 5 : (rule.severity === 'warn' ? 20 : 24);
    const contrib = Math.min(cap, counts[ev.event_type] * rule.weight);
    const prev = Math.min(cap, (counts[ev.event_type] - 1) * rule.weight);
    totalWeight += Math.max(0, contrib - prev);
    if (rule.severity === 'critical') criticalCount += 1;
  }
  return {
    totalEvents: (events || []).length,
    tabSwitches: counts.visibility_hidden || 0,
    fullscreenExits: counts.fullscreen_exit || 0,
    copyAttempts: (counts.copy_attempt || 0) + (counts.cut_attempt || 0),
    multiTabs: counts.multi_tab || 0,
    criticalCount,
    score: totalWeight,
    counts,
  };
}

module.exports = { PROCTOR_RULES, classifyEvent, summarizeEvents };
