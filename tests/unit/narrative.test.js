'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { synthResult, synthByBand } = require('../fixtures/synthResult');
const { buildCoupleNarrative } = require('../../src/assessment/coupleNarrative');
const { buildIndividualNarrative, displayName } = require('../../src/assessment/clinicalNarrative');

const NOW = '2027-01-01T10:00:00.000Z';
// رضا: حساسیت هیجانی بالا، سازگاری پایین | فاطمه: آرام، بسیار سازگار و گشوده
const reza = synthResult({ N: 23, E: 14, O: 13, A: 15, C: 16 }, { N2: 26, A4: 8, E1: 11 }, { seed: 'r' });
const fatemeh = synthResult({ N: 8, E: 19, O: 22, A: 26, C: 23 }, { A4: 27, E1: 25, O6: 24, A3: 27 }, { seed: 'f' });

function walkStrings(obj, fn) {
  if (typeof obj === 'string') return fn(obj);
  if (Array.isArray(obj)) return obj.forEach((v) => walkStrings(v, fn));
  if (obj && typeof obj === 'object') return Object.values(obj).forEach((v) => walkStrings(v, fn));
}

test('روایت زوج: نام‌ها، جهت تفاوت و مخاطب درست توصیه‌ها', () => {
  const n = buildCoupleNarrative(reza, fatemeh, 'رضا جنترانی', 'فاطمه احمدی', { now: NOW });
  assert.equal(n.p1Name, 'رضا');
  assert.equal(n.p2Name, 'فاطمه');
  const N = n.domains.find((d) => d.code === 'N');
  assert.equal(N.higher, 'p1');
  assert.ok(N.headline.startsWith('رضا نسبت به فاطمه'), N.headline);
  assert.ok(N.headline.includes('بالاتر است'));
  assert.ok(N.adviceP1.length && N.adviceP1.every((t) => t.startsWith('رضا')), 'توصیه‌های تنظیم هیجان باید خطاب به رضا باشد');
  assert.ok(N.adviceP2.some((t) => t.includes('تأیید')), 'فاطمه باید احساس رضا را تأیید کند');
  assert.ok(N.adviceP2.every((t) => t.startsWith('فاطمه')));
  const A = n.domains.find((d) => d.code === 'A');
  assert.equal(A.higher, 'p2');
  assert.ok(A.headline.startsWith('فاطمه نسبت به رضا'));
  assert.ok(A.adviceP2.some((t) => t.includes('نیازها')), 'فاطمه (سازگارتر) باید نیازهایش را بیان کند');
  // ترتیب عوامل بر اساس اهمیت پژوهشی: N و A اول
  assert.deepEqual(n.domains.map((d) => d.code), ['N', 'A', 'C', 'E', 'O']);
  // اولویت اول خطرها باید N یا A باشد
  // دور ۷: الگوی پافشاری/کناره‌گیری همراه با پرچم خشم بالاتر از N عمومی رتبه می‌گیرد
  assert.ok(['حساسیت هیجانی', 'سازگاری و مدارا', 'چرخه تندی و کوتاه‌آمدن'].includes(n.risks[0].title), n.risks[0].title);
  // الگوی شدید هم‌موضوع با A، عامل A را تکرار نمی‌کند
  assert.ok(!(n.risks.some((r) => r.title === 'سازگاری و مدارا') && n.risks.some((r) => r.title.startsWith('چرخه تندی'))), n.risks.map((r) => r.title).join(' | '));
});

test('روایت زوج: جابه‌جایی نفرات، جهت متن را درست برعکس می‌کند', () => {
  const n = buildCoupleNarrative(fatemeh, reza, 'فاطمه احمدی', 'رضا جنترانی', { now: NOW });
  const N = n.domains.find((d) => d.code === 'N');
  assert.equal(N.higher, 'p2');
  assert.ok(N.headline.startsWith('رضا نسبت به فاطمه'));
  assert.ok(N.adviceP2.every((t) => t.startsWith('رضا')));
  assert.ok(N.adviceP1.every((t) => t.startsWith('فاطمه')));
});

test('روایت زوج: همه بخش‌ها غیرخالی و بدون متغیر جایگزین‌نشده', () => {
  const n = buildCoupleNarrative(reza, fatemeh, 'رضا جنترانی', 'فاطمه احمدی', { now: NOW });
  assert.ok(Array.isArray(n.closestFacets), 'closestFacets'); // ممکن است خالی باشد: شباهت فقط در عامل‌های هم‌سطح گزارش می‌شود (دور ۳ بازبینی)
  for (const key of ['executiveSummary', 'domains', 'patterns', 'widestFacets', 'sharedStrengths', 'risks', 'scenarios', 'sessions', 'clinicianQuestions', 'redFlags', 'basis']) {
    assert.ok(Array.isArray(n[key]) && n[key].length > 0, `بخش ${key} خالی است`);
  }
  assert.ok(n.actionPlan.p1.length >= 5 && n.actionPlan.p2.length >= 5 && n.actionPlan.shared.length >= 3);
  assert.ok(n.communication.p1.say.length && n.communication.p1.avoid.length && n.communication.p2.say.length && n.communication.p2.avoid.length);
  assert.ok(n.sessions.length >= 5 && n.sessions[0].n === 1);
  assert.ok(n.disclaimer.includes('نه تشخیص بالینی'));
  for (const d of n.domains) assert.ok(d.headline && d.meaning && d.frictionText, d.code);
  walkStrings(n, (s) => {
    assert.ok(!/undefined|NaN|\{P\}|\{Q\}|\[object/.test(s), `متن معیوب: ${s}`);
  });
  // نام هر دو نفر در خلاصه اجرایی
  const summary = n.executiveSummary.join(' ');
  assert.ok(summary.includes('رضا') && summary.includes('فاطمه'));
  // برنامه عمل شخصی: هر وظیفه فقط درباره همان نفر شروع شود
  assert.ok(n.actionPlan.p1.every((t) => t.startsWith('رضا')), n.actionPlan.p1.find((t) => !t.startsWith('رضا')));
  assert.ok(n.actionPlan.p2.every((t) => t.startsWith('فاطمه')), n.actionPlan.p2.find((t) => !t.startsWith('فاطمه')));
});

test('نقاط قوت و روی دیگر آن‌ها برای هر نفر، با اثر بر طرف مقابل', () => {
  const n = buildCoupleNarrative(reza, fatemeh, 'رضا جنترانی', 'فاطمه احمدی', { now: NOW });
  const [pr, pf] = n.people;
  assert.ok(pr.strengths.length >= 5 && pf.strengths.length >= 5, 'هر نفر دست‌کم یک نقطه قوت در هر عامل');
  const aShadow = pf.shadows.find((s) => s.code === 'A');
  assert.ok(aShadow, 'A خیلی بالای فاطمه باید روی دیگر داشته باشد');
  assert.ok(aShadow.behaviours.some((b) => b.includes('خانواده')), 'مرزبندی با خانواده‌ها');
  assert.ok(aShadow.partnerImpact.startsWith('رضا'), 'اثر بر رضا');
  assert.ok(aShadow.selfAction.startsWith('فاطمه') && aShadow.partnerAction.startsWith('رضا'));
  // دور ۷: E فاطمه متوسط است؛ «روی دیگر» خرده‌مقیاسی فقط وقتی عامل مادر هم در همان قطب باشد
  assert.ok(!pf.shadows.some((s) => s.code === 'E1'), 'صمیمیت در عامل متوسط روی دیگر نمی‌گیرد');

  // C خیلی بالا → کمال‌گرایی؛ N خیلی پایین → کم‌اهمیت‌شمردن نگرانی (دور ۸: قطب‌های سازگار فقط در سطح افراطی، حداکثر دو مورد)
  const neat = synthResult({ N: 4, E: 19, O: 17.75, A: 20.6, C: 29 }, {}, { seed: 'c' });
  const ind = buildIndividualNarrative(neat, 'سید علی مرادی', { now: NOW });
  assert.equal(ind.name, 'علی');
  const codes = ind.shadows.map((s) => s.code);
  assert.ok(codes.includes('C') && codes.includes('N'), codes.join(','));
  assert.ok(ind.shadows.find((s) => s.code === 'C').behaviours.some((b) => b.includes('کمال‌گرایی')));
});

test('نمره‌های برابر: متن «هم‌سطح» و بدون ادعای بالاتر بودن', () => {
  // نمره ۱۶ در همه سؤال‌ها پاسخ‌دهی یکنواخت و نامعتبر است؛ برای آزمون «هم‌سطح» از نیم‌رخ معتبر متوسط استفاده می‌شود
  const same = synthByBand({ N: 'a', E: 'a', O: 'a', A: 'a', C: 'a' }, {}, { seed: 's' });
  const n = buildCoupleNarrative(same, same, 'مینا', 'مهدی', { now: NOW });
  for (const d of n.domains) {
    assert.equal(d.higher, 'tie');
    assert.ok(d.headline.includes('هم‌سطح'), d.headline);
    assert.ok(!d.headline.includes('بالاتر است'));
  }
  assert.equal(n.widestFacets.length, 0);
  assert.ok(n.executiveSummary.join(' ').includes('تفاوت قابل اتکایی ندارند'));
  assert.ok(n.scenarios.length >= 3 && n.sessions.length >= 5 && n.actionPlan.p1.length >= 1);
});

test('اعتبار نامعتبر: هشدار در خلاصه، blocking و پرچم قرمز', () => {
  const bad = synthResult({ N: 16, E: 16, O: 16, A: 16, C: 16 }, {}, { seed: 'b', failAttention: true, fast: true });
  assert.equal(bad.validity.status, 'invalid');
  const n = buildCoupleNarrative(bad, fatemeh, 'علی', 'زهرا', { now: NOW });
  assert.equal(n.validity.blocking, true);
  assert.ok(n.executiveSummary[0].includes('نامعتبر'));
  assert.ok(n.redFlags.some((f) => f.who === 'علی' && f.level === 'high' && f.text.includes('نامعتبر')));
  assert.equal(n.risks[0].title, 'اعتبار پاسخ‌نامه');
  const ind = buildIndividualNarrative(bad, 'علی', { now: NOW });
  assert.equal(ind.validity.status, 'invalid');
  assert.ok(ind.validity.items.length > 0);
});

test('روایت فردی: همه بخش‌ها غیرخالی، قطعی و بدون متن معیوب', () => {
  const a = buildIndividualNarrative(reza, 'رضا جنترانی', { now: NOW });
  const b = buildIndividualNarrative(reza, 'رضا جنترانی', { now: NOW });
  assert.deepEqual(a, b, 'خروجی باید قطعی باشد');
  for (const key of ['summary', 'domains', 'strengths', 'vulnerabilities', 'relationshipStyle', 'workStyle', 'recommendations', 'clinicianQuestions', 'basis']) {
    assert.ok(a[key].length > 0, key);
  }
  assert.ok(a.summary.join(' ').includes('رضا'));
  assert.ok(a.redFlags.some((f) => f.text.includes('N2')), 'خشم زودرس + سازش کم باید پرچم شود');
  walkStrings(a, (s) => assert.ok(!/undefined|NaN|\{P\}|\{Q\}/.test(s), s));
});

test('نام نمایشی: پیشوند و نام کوچک تکراری', () => {
  assert.equal(displayName('رضا جنترانی'), 'رضا');
  assert.equal(displayName('سیده مریم حسینی'), 'مریم'); // دور ۸: پیشوند فقط در نام کامل سرصفحه
  assert.equal(displayName('علی احمدی', 'علی رضایی'), 'علی احمدی');
  assert.equal(displayName(''), 'مراجع');
});
