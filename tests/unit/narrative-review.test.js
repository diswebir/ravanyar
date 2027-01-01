'use strict';
// آزمون‌های بازگشتی حاصل از دورهای بازبینی سه‌گانه (روان‌سنج، زوج‌درمانگر، ویراستار فارسی)
const test = require('node:test');
const assert = require('node:assert/strict');
const { synthByBand } = require('../fixtures/synthResult');
const { buildCoupleNarrative } = require('../../src/assessment/coupleNarrative');
const { buildIndividualNarrative } = require('../../src/assessment/clinicalNarrative');

const NOW = '2027-01-01T14:00:00Z';
const avg = { N: 'a', E: 'a', O: 'a', A: 'a', C: 'a' };
function strings(obj, out = []) {
  if (typeof obj === 'string') out.push(obj);
  else if (Array.isArray(obj)) obj.forEach((v) => strings(v, out));
  else if (obj && typeof obj === 'object') Object.values(obj).forEach((v) => strings(v, out));
  return out;
}

test('هر دو N خیلی بالا: نفر پایین‌تر «آرام» توصیف نمی‌شود و سناریوی بحران متقارن است', () => {
  const a = synthByBand({ ...avg, N: 'vh' }, { N3: 26 }, { seed: 'a' });
  const b = synthByBand({ ...avg, N: 'h' }, {}, { seed: 'b' });
  const n = buildCoupleNarrative(a, b, 'امیر رحیمی', 'سارا کریمی', { now: NOW });
  const N = n.domains.find((d) => d.code === 'N');
  assert.ok(!/آرام‌تر می‌ماند|زیر فشار آرام می‌ماند/.test(N.meaning), N.meaning);
  assert.ok(N.meaning.includes('هر کدام') || N.meaning.includes('سارا احساسات'), N.meaning);
  const crisis = n.scenarios.find((s) => s.area.startsWith('استرس'));
  assert.equal(crisis.severity, 3);
  assert.ok(crisis.situation.includes('هم‌زمان'));
  assert.ok(crisis.p1Response.includes('آرام‌سازی خودش') && crisis.p2Response.includes('آرام‌سازی خودش'));
  assert.ok(n.redFlags.some((f) => f.who === 'هر دو'));
  assert.ok(!n.executiveSummary.join(' ').includes('همین مهارت‌ها'));
});

test('هر دو A بسیار پایین: نفر بالاتر «اهل کوتاه‌آمدن» توصیف نمی‌شود', () => {
  const a = synthByBand({ ...avg, A: 'vl' }, { A1: 6 }, { seed: 'm' });
  const b = synthByBand({ ...avg, A: 'vl', N: 'h' }, {}, { seed: 'n' });
  const n = buildCoupleNarrative(a, b, 'محمد', 'نگار', { now: NOW });
  const A = n.domains.find((d) => d.code === 'A');
  assert.ok(!A.meaning.includes('کوتاه‌آمدن است'), A.meaning);
  assert.ok(A.meaning.includes('پافشاری'), A.meaning);
  assert.ok(n.patterns.some((p) => p.key.startsWith('lowtrust')), 'اعتماد بسیار پایین باید الگوی زوجی بسازد');
});

test('زوج کاملاً متوسط: هیچ خطر یا الگوی ساختگی، تفاوت ساختگی در بحران یا «گرمی/صداقت دوطرفه» ندارد', () => {
  const a = synthByBand(avg, {}, { seed: 'x' });
  const b = synthByBand(avg, {}, { seed: 'y' });
  const n = buildCoupleNarrative(a, b, 'علی رضایی', 'علی‌اکبر نوری', { now: NOW });
  assert.equal(n.risks.length, 0, JSON.stringify(n.risks.map((r) => r.title)));
  assert.ok(!n.patterns.some((p) => p.key === 'power'));
  const crisis = n.scenarios.find((s) => s.area.startsWith('استرس'));
  assert.ok(!crisis.situation.includes('زودتر نگران'), crisis.situation);
  const titles = n.sharedStrengths.map((s) => s.title);
  assert.ok(!titles.includes('گرمی عاطفی دوطرفه') && !titles.includes('صداقت دوطرفه'), titles.join('،'));
  assert.ok(!titles.some((t) => t.startsWith('شباهت در')), titles.join('،'));
});

test('رقابت تصمیم‌گیری وقتی یکی اهل کوتاه‌آمدن است ساخته نمی‌شود', () => {
  const a = synthByBand({ ...avg, E: 'vh' }, { E3: 30 }, { seed: 'k' });
  const b = synthByBand({ ...avg, E: 'vh', A: 'vh' }, { E3: 26, A4: 28 }, { seed: 'h' });
  const n = buildCoupleNarrative(a, b, 'کاوه', 'مهسا', { now: NOW });
  assert.ok(!n.patterns.some((p) => p.key === 'power'));
});

test('عدد و نام همراه‌اند؛ بدون رقم لاتین، گیومه تودرتو یا پرانتز تودرتو', () => {
  const r = synthByBand({ N: 'vh', E: 'a', O: 'l', A: 'vl', C: 'l' }, { N2: 26, A4: 8, E1: 14 }, { seed: 'r' });
  const f = synthByBand({ N: 'l', E: 'h', O: 'vh', A: 'vh', C: 'h' }, { A4: 30, E1: 28, O6: 27, A3: 30, O3: 28 }, { seed: 'f' });
  const n = buildCoupleNarrative(r, f, 'رضا جنترانی', 'فاطمه احمدی', { now: NOW });
  const vg = n.patterns.find((p) => p.key === 'values-gap');
  assert.ok(vg && /فاطمه ۲۷، رضا ۱۶/.test(vg.text), vg && vg.text);
  for (const s of strings({ ...n, basis: [], version: '', generatedAt: '', overallScore: 0 })) {
    if (/^[A-Za-z0-9_-]*$/.test(s)) continue; // شناسه‌های داخلی
    // نام ابزارهای غربالگری (ایزوله دوجهتی) کد لاتین مجازند
    const noTools = s.replace(/\u2066[^\u2069]*\u2069/g, '');
    assert.ok(!/(?<![NEOAC])[0-9]/.test(noTools), `رقم لاتین: ${s}`);
    assert.ok(!/«[^»]*«/.test(s), `گیومه تودرتو: ${s}`);
    assert.ok(!/\([^)]*\(/.test(s), `پرانتز تودرتو: ${s}`);
  }
  // برنامه عمل رضا باید وقفه/ترمیم پس از خشم را در سه مورد اول داشته باشد
  assert.ok(n.actionPlan.p1.slice(0, 3).some((t) => t.includes('وقفه') || t.includes('ترمیم')), n.actionPlan.p1.slice(0, 3).join(' | '));
  // هر جلسه میانی یک تمرکز شخصی‌شده با نام دارد
  assert.ok(n.sessions.every((s) => Array.isArray(s.focus) && s.focus.length && s.focus.join(' ').trim()), 'هیچ جلسه‌ای تمرکز خالی ندارد');
  assert.ok(n.sessions.filter((s) => !['intimacy', 'closing', 'intro', 'safety'].includes(s.topic)).every((s) => /رضا|فاطمه|کنید|پیشگیرانه/.test(s.focus.join(' '))));
});

test('پاسخ‌نامه نامعتبر: suppressed و بدون «نخستین گام»', () => {
  const bad = synthByBand(avg, {}, { seed: 'b', failAttention: true, fast: true });
  const ok = synthByBand({ ...avg, N: 'l' }, {}, { seed: 'w' });
  const n = buildCoupleNarrative(bad, ok, 'حمید', 'مریم', { now: NOW });
  assert.equal(n.suppressed, true);
  assert.ok(!n.executiveSummary.some((t) => t.startsWith('نخستین گام')));
  assert.ok(n.validity.items[0].flags.every((t) => !/[0-9]/.test(t)), n.validity.items[0].flags.join(' | '));
  const ind = buildIndividualNarrative(bad, 'حمید', { now: NOW });
  assert.equal(ind.suppressed, true);
});

test('ادعای خرده‌مقیاسی با عامل هنجاردار ناهمسو نیست و ناهمسویی توضیح داده می‌شود', () => {
  // C پایین ولی چند خرده‌مقیاس C در باند خام «بالا»
  const r = synthByBand({ ...avg, C: 'l' }, { C5: 12, C1: 23, C2: 23, C3: 23, C4: 23, C6: 23 }, { seed: 'r' });
  const ind = buildIndividualNarrative(r, 'رضا', { now: NOW });
  const C = ind.domains.find((d) => d.code === 'C');
  // دور ۷: نمره C (۱۲۷) کمتر از ۴ نمره با مرز «متوسط» فاصله دارد → مرزی و در حکم متوسط؛ C5 پایین جداگانه گزارش می‌شود
  assert.equal(C.edge, true);
  assert.ok(C.text.includes('نزدیک مرز'), C.text);
  assert.ok(C.facets.some((f) => f.name === 'خویشتن‌داری'), JSON.stringify(C.facets.map((f) => f.name)));
  assert.ok(!ind.shadows.some((s) => s.code.startsWith('C')), ind.shadows.map((s) => s.code).join(','));
  assert.ok(!/همه|سایر عوامل در محدوده متوسط قرار دارند/.test(ind.summary[0]) || ind.summary[0].includes('متوسط'));
  // نقطه قوت N بالا ادعای همدلی نمی‌کند
  const hiN = buildIndividualNarrative(synthByBand({ ...avg, N: 'vh' }, {}, { seed: 'q' }), 'سارا', { now: NOW });
  assert.ok(!hiN.strengths.some((s) => s.text.includes('احساسات دیگران را عمیق درک')));
});

test('دور ۲: هم‌باند در سرتیتر، روی دیگر قطب پایین/N بالا، روی دیگر مشترک و پرچم A پایین هر دو', () => {
  const a = synthByBand({ ...avg, N: 'vh' }, {}, { seed: 'a' });
  const b = synthByBand({ ...avg, N: 'vh' }, { N1: 30 }, { seed: 'b' });
  const n = buildCoupleNarrative(a, b, 'امیر', 'سارا', { now: NOW });
  const N = n.domains.find((d) => d.code === 'N');
  assert.ok(N.headline.includes('هر دو «بسیار بالا»'), N.headline);
  assert.ok(!N.headline.includes('در برابر «بسیار بالا»'));

  const reza = synthByBand({ N: 'vh', E: 'a', O: 'l', A: 'vl', C: 'l' }, { N2: 26, A4: 8 }, { seed: 'r' });
  const ind = buildIndividualNarrative(reza, 'رضا', { now: NOW });
  const keys = ind.shadows.map((s) => s.key).filter(Boolean);
  assert.ok(keys.includes('N_hi') && keys.includes('A_lo'), keys.join(','));

  const k = synthByBand({ N: 'vl', E: 'vh', O: 'a', A: 'a', C: 'vh' }, {}, { seed: 'k' });
  const m = synthByBand({ N: 'vl', E: 'vh', O: 'a', A: 'a', C: 'vh' }, {}, { seed: 'h' });
  const c = buildCoupleNarrative(k, m, 'کاوه', 'مهسا', { now: NOW });
  const cSh = c.people[0].shadows.find((s) => s.key === 'C_hi');
  assert.ok(cSh && cSh.shared && cSh.partnerAction.startsWith('کاوه و مهسا'), cSh && cSh.partnerAction);
  const nSh = c.people[0].shadows.find((s) => s.key === 'N_lo');
  assert.ok(!nSh || !nSh.partnerAction.includes('قرارداد وقفه'), nSh && nSh.partnerAction);
  assert.ok(!c.actionPlan.p2.some((t) => t.includes('نیاز کاوه به نظم')), c.actionPlan.p2.join(' | '));

  const lo1 = synthByBand({ ...avg, A: 'vl' }, {}, { seed: 'x' });
  const lo2 = synthByBand({ ...avg, A: 'l' }, {}, { seed: 'y' });
  const l = buildCoupleNarrative(lo1, lo2, 'محمد', 'نگار', { now: NOW });
  assert.ok(l.redFlags.some((f) => f.who === 'هر دو' && f.text.includes('سازگاری پایین')));
});

test('دور ۳: نامعتبر بدون شاخص و تفسیر در خلاصه؛ شباهت‌ها بدون تناقض با عامل؛ پرسش‌های شخصی‌شده', () => {
  const bad = synthByBand(avg, {}, { seed: 'b', failAttention: true, fast: true });
  const ok = synthByBand({ ...avg, E: 'h' }, {}, { seed: 'w' });
  const n = buildCoupleNarrative(bad, ok, 'حمید', 'مریم', { now: NOW });
  const sum = n.executiveSummary.join(' ');
  assert.ok(sum.includes('حمید') && !sum.includes('از ۱۰۰') && !sum.includes('مهم‌ترین'), sum);
  assert.ok(buildIndividualNarrative(bad, 'حمید', { now: NOW }).summary.length === 1);

  const r = synthByBand({ N: 'vh', E: 'a', O: 'l', A: 'vl', C: 'l' }, { N2: 26, A4: 8, C5: 14, C1: 23, C2: 23, C3: 23, C4: 23, C6: 23 }, { seed: 'r' });
  const f = synthByBand({ N: 'l', E: 'h', O: 'vh', A: 'vh', C: 'h' }, { C1: 25, C2: 25, C3: 25, C4: 25, C6: 25 }, { seed: 'f' });
  const c = buildCoupleNarrative(r, f, 'رضا', 'فاطمه', { now: NOW });
  assert.ok(!c.closestFacets.some((x) => x.code.startsWith('C')), c.closestFacets.map((x) => x.code).join(','));
  assert.ok(c.clinicianQuestions.some((q) => q.includes('وقتی رضا نگران یا دلخور است')), c.clinicianQuestions.slice(0, 4).join(' | '));
  assert.ok(!c.clinicianQuestions.some((q) => q.includes('«شاخص')));
});

test('دور ۴: الگوی شدید تندی در فهرست خطرها می‌ماند و توصیه فردی تکراری نیست', () => {
  const r = synthByBand({ N: 'vh', E: 'a', O: 'l', A: 'vl', C: 'l' }, { N2: 26, A4: 8 }, { seed: 'r' });
  const f = synthByBand({ N: 'l', E: 'h', O: 'vh', A: 'vh', C: 'h' }, { A4: 30 }, { seed: 'f' });
  // جابه‌جایی نفرات: نفر تندخو p2 است؛ تمرکز پیشنهادی باید خطاب به او باشد
  const n = buildCoupleNarrative(f, r, 'فاطمه', 'رضا', { now: NOW });
  const hostile = n.risks.find((x) => x.title.startsWith('چرخه تندی'));
  assert.ok(hostile, n.risks.map((x) => x.title).join(' | '));
  assert.ok(hostile.focus.startsWith('رضا'), hostile.focus);
  const m = buildIndividualNarrative(synthByBand({ N: 'vl', E: 'vh', O: 'h', A: 'vh', C: 'vh' }, {}, { seed: 'h' }), 'مهسا', { now: NOW });
  assert.ok(!m.recommendations.some((t) => t.includes('روی دیگر «نظم و وظیفه‌شناسی')), m.recommendations.join(' | '));
});
