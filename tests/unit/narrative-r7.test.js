'use strict';
// آزمون‌های بازگشتی دور ۷ بازبینی مستقل (روان‌سنج R1، زوج‌درمانگر R2، ویراستار فارسی R3)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { synthResult, synthByBand } = require('../fixtures/synthResult');
const { buildCoupleNarrative } = require('../../src/assessment/coupleNarrative');
const { buildIndividualNarrative, impressionCheck, indexResult } = require('../../src/assessment/clinicalNarrative');

const NOW = 'Fri 2027-01-01 7:00 PM (UTC+03:30)';
const avg = { N: 'a', E: 'a', O: 'a', A: 'a', C: 'a' };
function strings(obj, out = []) {
  if (typeof obj === 'string') out.push(obj);
  else if (Array.isArray(obj)) obj.forEach((v) => strings(v, out));
  else if (obj && typeof obj === 'object') Object.values(obj).forEach((v) => strings(v, out));
  return out;
}
const allText = (n) => strings({ ...n, basis: [] }).join('\n');
const reza = synthByBand({ N: 'vh', E: 'a', O: 'l', A: 'l', C: 'a' }, { N2: 26, N5: 22, C5: 14, A4: 8, E1: 14 }, { seed: 'r' });
const fatemeh = synthByBand({ N: 'l', E: 'h', O: 'vh', A: 'vh', C: 'h' }, { A4: 30, E1: 28, O6: 27, A3: 30, O3: 28 }, { seed: 'f' });

test('R1: نیم‌رخ کاملاً متوسط هیچ خطر، الگو، روی دیگر یا پرچم قرمزی نمی‌سازد', () => {
  const a = synthByBand(avg, {}, { seed: 'p' });
  const b = synthByBand(avg, {}, { seed: 'q' });
  const n = buildCoupleNarrative(a, b, 'آرش نادری', 'نیلوفر امینی', { now: NOW });
  assert.equal(n.risks.length, 0);
  assert.equal(n.patterns.length, 0);
  assert.equal(n.redFlags.length, 0);
  assert.ok(n.people.every((p) => p.shadows.length === 0));
  // دور ۸: مصاحبه فردی برای همه زوج‌ها روال است؛ سطح توجه «معمول»
  assert.equal(n.concern.level, 'routine');
  const ind = buildIndividualNarrative(a, 'آرش', { now: NOW });
  assert.equal(ind.shadows.length, 0);
  assert.ok(!ind.summary.join(' ').includes('خرده‌مقیاس‌های بسیار'));
});

test('R1: خرده‌مقیاس‌های هنجاری (C4=۲۵، C2=۲۴، E3=۲۴ در عامل‌های متوسط) افراطی یا مشکل‌ساز خوانده نمی‌شوند', () => {
  const r = synthResult({ N: 11, E: 19, O: 18, A: 20.5, C: 22.5 }, { C4: 25, C2: 24, E3: 24 }, { seed: 'mk' });
  const ind = buildIndividualNarrative(r, 'مینا کاظمی', { now: NOW });
  assert.equal(ind.shadows.length, 0, ind.shadows.map((s) => s.trait).join(' | '));
  assert.ok(!ind.summary.join(' ').includes('بسیار بالاتر از میانگین'), ind.summary.join(' '));
  assert.ok(!ind.recommendations.some((t) => t.includes('روی دیگر')));
  const m = buildCoupleNarrative(r, synthResult({ N: 11, E: 19, O: 18, A: 20.5, C: 22.5 }, { C4: 24 }, { seed: 'by' }), 'مینا', 'بهرام', { now: NOW });
  assert.ok(!m.patterns.some((p) => p.key === 'both-ambitious'));
});

test('R1: خرده‌مقیاس‌های نزدیک میانگین در عامل‌های متوسط «تشدید دوطرفه/ترکیب کلاسیک» نمی‌سازند', () => {
  const a = synthByBand(avg, { N2: 19, A4: 13, N1: 19, A1: 13 }, { seed: 'bf1' });
  const b = synthByBand(avg, { N2: 19, A4: 13, O6: 9 }, { seed: 'bf2' });
  const n = buildCoupleNarrative(a, b, 'حسین', 'ترانه', { now: NOW });
  assert.ok(!n.patterns.some((p) => p.key === 'mutual-escalation'));
  assert.ok(!n.patterns.some((p) => p.severity >= 3));
  assert.ok(!allText(n).includes('ترکیب کلاسیک'));
  assert.ok(n.overallLabel !== 'هم‌خوانی بسیار بالا' || !n.safetyFirst);
});

test('R1/R2: مطلوب‌نمایی (N بسیار پایین + A و C بالا) پرچم می‌خورد، شاخص سقف می‌گیرد و پرسش مصاحبه دارد', () => {
  const a = synthByBand({ N: 'vl', E: 'vh', O: 'h', A: 'vh', C: 'vh' }, {}, { seed: 'fg1' });
  const b = synthByBand({ N: 'vl', E: 'h', O: 'h', A: 'vh', C: 'vh' }, {}, { seed: 'fg2' });
  assert.equal(impressionCheck(indexResult(a)).flag, true);
  const n = buildCoupleNarrative(a, b, 'بابک', 'الهام', { now: NOW });
  assert.equal(n.validity.pim, true);
  assert.ok(n.executiveSummary[0].startsWith('احتیاط') && n.executiveSummary[0].includes('مطلوب‌نمایی'));
  // دور ۸: زیر مطلوب‌نمایی شاخص قراردادی عددی گزارش نمی‌شود و پرچم در مسیر «اعتبار» است، نه امنیت
  assert.equal(n.index.reliable, false);
  assert.equal(n.index.score, null);
  assert.ok(n.redFlags.some((f) => f.key === 'pim' && f.track === 'validity' && f.text.includes('احتمال مطلوب‌نمایی')));
  assert.ok(n.clinicianQuestions.some((q) => q.includes('خوب دیده شدن')));
  const ind = buildIndividualNarrative(a, 'بابک', { now: NOW });
  assert.equal(ind.validity.pim, true);
  assert.ok(ind.summary[0].includes('مطلوب‌نمایی'));
  assert.ok(ind.domains[0].text.startsWith('یافته موقت'));
});

test('R1: خطای اندازه‌گیری — تفاوت کمتر از ۱۷ نمره «هم‌سطح» است و «معنادار» ادعا نمی‌شود', () => {
  const a = synthResult({ N: 13.3, E: 19, O: 19, A: 20, C: 22 }, {}, { seed: 'e1' });
  const b = synthResult({ N: 14.2, E: 19, O: 19, A: 20, C: 22 }, {}, { seed: 'e2' });
  const n = buildCoupleNarrative(a, b, 'مهدی', 'زهره', { now: NOW });
  const N = n.domains.find((d) => d.code === 'N');
  assert.equal(N.higher, 'tie', N.headline);
  assert.ok(N.headline.includes('هم‌سطح'));
  assert.equal(n.risks.length, 0);
  assert.ok(!allText(n).includes('معنادار'));
  // نمره نزدیک مرز (۸۴ با مرز ۸۰) مرزی و در حکم متوسط است
  assert.ok(N.headline.includes('نزدیک مرز'), N.headline);
});

test('R1/R2/R3: نفر متوسط نقش «کوتاه‌آینده» یا «پافشارکننده» نمی‌گیرد', () => {
  const a = synthByBand(avg, {}, { seed: 'av' });
  const b = synthByBand({ ...avg, A: 'vl' }, {}, { seed: 'ol' });
  const n = buildCoupleNarrative(a, b, 'پویا', 'شیما', { now: NOW });
  const A = n.domains.find((d) => d.code === 'A');
  assert.ok(!A.frictionText.includes('پویا برای حفظ آرامش زودتر کوتاه می‌آید'), A.frictionText);
  assert.ok(A.frictionText.startsWith('شیما'), A.frictionText);
  assert.ok(!A.adviceP1.some((t) => t.includes('کوتاه‌آمدن همیشگی')));
  // c6: سازگاری متوسط کاوه در برابر بسیار بالای مهسا → کاوه «یک‌طرفه» توصیف نمی‌شود
  const k = synthByBand({ N: 'vl', E: 'vh', O: 'vh', A: 'a', C: 'vh' }, { C4: 31, E3: 30 }, { seed: 'k' });
  const m = synthByBand({ N: 'vl', E: 'vh', O: 'h', A: 'vh', C: 'vh' }, { A1: 31, A6: 31 }, { seed: 'h' });
  const c = buildCoupleNarrative(k, m, 'کاوه', 'مهسا', { now: NOW });
  const cA = c.domains.find((d) => d.code === 'A');
  assert.ok(!cA.frictionText.includes('یک‌طرفه'), cA.frictionText);
  // O: هر دو بالا → تفاوت در میزان، نه «خشک یا بسته»
  const cO = c.domains.find((d) => d.code === 'O');
  assert.ok(!/خشک یا بسته|بسته یا سخت‌گیر/.test(allText(c)), 'مهسای گشوده «بسته» خوانده نشود');
  assert.ok(cO.frictionText.includes('در میزان') || cO.gapLevel === 0, cO.frictionText);
});

test('R3: جهت «پررنگ‌تر» در قطب پایین به نفر پایین‌تر نسبت داده می‌شود (باگ c3)', () => {
  const a = synthByBand({ ...avg, A: 'vl' }, {}, { seed: 'm' });
  const b = synthByBand({ ...avg, A: 'l' }, {}, { seed: 'n' });
  const n = buildCoupleNarrative(a, b, 'محمد', 'نگار', { now: NOW });
  const A = n.domains.find((d) => d.code === 'A');
  if (A.gapLevel > 0) assert.ok(A.meaning.includes('در محمد پررنگ‌تر'), A.meaning);
});

test('R2/R3: نقش آرام‌کننده بر پایه گشودگی به احساسات نفر آرام‌تر است و تربیت فرزند تناقض ندارد', () => {
  const n = buildCoupleNarrative(reza, fatemeh, 'رضا جنترانی', 'فاطمه احمدی', { now: NOW });
  const N = n.domains.find((d) => d.code === 'N');
  assert.ok(!N.frictionText.includes('با استدلال'), N.frictionText);
  assert.ok(N.frictionText.includes('گفت‌وگو'), N.frictionText);
  const crisis = n.scenarios.find((s) => s.area.startsWith('استرس'));
  assert.ok(crisis.situation.includes('فاطمه تلاش می‌کند با گفت‌وگو کمک کند'), crisis.situation);
  const txt = allText(n);
  assert.ok(!txt.includes('منطقی‌تر و سخت‌گیرتر'));
  assert.ok(!txt.includes('بازی دهد'));
});

test('R1: سازگاری پایین صداقت خوانده نمی‌شود و N بالا «تشخیص دقیق خطر» نیست', () => {
  const ind = buildIndividualNarrative(reza, 'رضا', { now: NOW });
  const txt = allText(ind);
  assert.ok(!/صادق و رک|صداقت، صراحت|هوشیاری نسبت به خطر|زودتر از دیگران متوجه نشانه/.test(txt));
  const c = buildCoupleNarrative(reza, fatemeh, 'رضا', 'فاطمه', { now: NOW });
  const sum = c.executiveSummary.join(' ');
  assert.ok(!sum.includes('عمق تجربه هیجانی') && !sum.includes('استقلال رأی'), 'قطب خطر در «نقاط قوت برجسته» خلاصه نمی‌آید');
});

test('R1/R2: دروازه امنیت — با پرچم خشم، جلسه نخست مصاحبه فردی و غربالگری است و نفر کوتاه‌آینده به رویارویی تشویق نمی‌شود', () => {
  const n = buildCoupleNarrative(reza, fatemeh, 'رضا', 'فاطمه', { now: NOW });
  assert.equal(n.safetyFirst, true);
  assert.equal(n.sessions[0].topic, 'safety');
  assert.ok(n.sessions[0].title.includes('غربالگری امنیت'));
  assert.ok(n.clinicianQuestions[0].startsWith('در مصاحبه فردی جداگانه'));
  assert.equal(n.concern.level, 'elevated');
  const txt = allText(n);
  assert.ok(!txt.includes('با این لحن نمی‌توانم ادامه دهم'));
  assert.ok(n.overallLabel !== 'هم‌خوانی بسیار بالا');
});

test('R2/R3: برچسب‌های شرم‌آور و نام‌های مبهم در متن روایت نیست؛ واژگان باند یکدست', () => {
  const n = buildCoupleNarrative(reza, fatemeh, 'رضا', 'فاطمه', { now: NOW });
  const ind = buildIndividualNarrative(reza, 'رضا', { now: NOW });
  for (const txt of [allText(n), allText(ind)]) {
    const bad = /پرخاشگری(?! کلامی)|تبعیت|«اعمال»|سادگی|خیلی بالا|دلپذیر بودن|باوجدان بودن|انعطاف‌پذیری \(/;
    assert.ok(!bad.test(txt), txt.match(bad));
    assert.ok(!/تند، .* عقب‌نشین/.test(txt));
  }
  assert.ok(n.patterns.some((p) => p.title === 'چرخه تندی و کوتاه‌آمدن'));
});

test('R1/R2 دور ۸: قطب خطر روی دیگر دارد؛ قطب سازگار فقط در سطح افراطی؛ حداکثر ۲ عاملی و ۳ کل', () => {
  for (const r of [reza, fatemeh]) {
    const ind = buildIndividualNarrative(r, 'x', { now: NOW });
    const x = indexResult(r);
    assert.ok(ind.shadows.length <= 3 && ind.shadows.filter((s) => s.level === 'domain').length <= 2);
    if (x.di('N') >= 3) assert.ok(ind.shadows.some((s) => s.key === 'N_hi'));
    for (const s of ind.shadows.filter((z) => z.level === 'domain' && z.adaptive)) {
      const di = x.di(s.code);
      assert.ok(di === 0 || di === 4, `${s.key} در سطح غیرافراطی`);
    }
  }
});

test('R1/R3: پاسخ‌نامه نامعتبر — جدول سرصفحه نمره نشان نمی‌دهد و پیام‌ها روشن است', () => {
  const bad = synthByBand(avg, {}, { seed: 'b', failAttention: true, fast: true });
  const ok = synthByBand({ ...avg, N: 'l' }, {}, { seed: 'w' });
  const n = buildCoupleNarrative(bad, ok, 'حمید', 'مریم', { now: NOW });
  assert.equal(n.invalid.p1, true);
  const flags = n.validity.items[0].flags.join(' ');
  assert.ok(!flags.includes('۱۰۰٪') && !flags.includes('100'), flags);
  assert.ok(flags.includes('سؤال‌های کنترل توجه') && flags.includes('زمان پاسخ'), flags);
  assert.ok(!n.validity.advice.includes('مرور اولیه'));
  const ejs = require('ejs');
  const view = path.join(__dirname, '../../views/couples/analysis.ejs');
  const { makeFmt, VALIDITY_LABEL, BAND_LABEL } = require('../../src/utils/format');
  const html = ejs.render(fs.readFileSync(view, 'utf8'), {
    clinicName: 'x', fmt: makeFmt('Asia/Tehran'), labels: { validity: VALIDITY_LABEL, band: BAND_LABEL }, user: null, shell: false, nav: '', flash: null, csrf: '', printMode: false,
    canViewReports: true, generatedAt: new Date(), title: 't', couple: { id: 1, title: 't', psychologist_note: '' }, a1: { id: 1 }, a2: { id: 2 }, n,
  }, { filename: view });
  const table = html.slice(html.indexOf('an-score-table'), html.indexOf('</table>'));
  assert.ok(table.includes('an-void'), 'ستون نفر نامعتبر باید «—» باشد');
  assert.equal((table.match(/class="an-void">—/g) || []).length, 5, 'هر پنج نمره نفر نامعتبر در جدول سرصفحه «—» شود');
});

test('R3: تکرار — متن اصطکاک عامل فقط یک بار کامل می‌آید؛ خلاصه به بخش‌ها ارجاع می‌دهد', () => {
  const n = buildCoupleNarrative(reza, fatemeh, 'رضا', 'فاطمه', { now: NOW });
  const N = n.domains.find((d) => d.code === 'N');
  const blob = [...n.executiveSummary, ...n.risks.map((r) => r.why)].join('\n');
  assert.ok(!blob.includes(N.frictionText));
  assert.ok(n.actionPlan.p1.length <= 6 && n.actionPlan.p2.length <= 6);
  const avoidAll = [...n.communication.p1.avoid, ...n.communication.p2.avoid].join(' ');
  assert.ok(!avoidAll.includes('چهار الگوی فرساینده'), 'چهار الگو فقط یک بار در بخش مشترک');
  assert.ok(!n.sharedStrengths.some((s) => s.title === 'انگیزه برای آماده‌شدن'));
  assert.ok(n.consent && n.consent.includes('رضایت'));
});

test('R3: «بیشترین تفاوت‌ها» خالی باشد ادعای «تفاوت در خرده‌مقیاس‌ها» در خلاصه نمی‌آید', () => {
  const a = synthByBand(avg, {}, { seed: 'x' });
  const b = synthByBand(avg, { E1: 20 }, { seed: 'y' });
  const n = buildCoupleNarrative(a, b, 'علی رضایی', 'علی‌اکبر نوری', { now: NOW });
  assert.equal(n.widestFacets.length, 0);
  assert.ok(!n.executiveSummary.join(' ').includes('خرده‌مقیاس‌ها دیده می‌شود'));
  const ind = buildIndividualNarrative(a, 'علی', { now: NOW });
  assert.ok(!ind.summary.join(' ').includes('مهم‌ترند'));
});

test('R3: گزارش فردی متن قالب زوجی ندارد', () => {
  const ind = buildIndividualNarrative(reza, 'رضا', { now: NOW });
  assert.ok(!allText(ind).includes('کار زوجی'));
});

test('R2: برنامه جلسات ساختار کامل دارد، تمرکز خالی ندارد و جلسه صمیمیت و خانواده دارد', () => {
  for (const [a, b] of [[reza, fatemeh], [synthByBand(avg, {}, { seed: 'p' }), synthByBand(avg, {}, { seed: 'q' })]]) {
    const n = buildCoupleNarrative(a, b, 'الف', 'ب', { now: NOW });
    for (const s of n.sessions) {
      assert.ok(s.duration && s.measure && s.goals.length, s.title);
      assert.ok(s.focus.length && s.focus.every((t) => t.trim()), `تمرکز خالی: ${s.title}`);
    }
    assert.ok(n.sessions.some((s) => s.topic === 'intimacy'));
    assert.ok(n.sessions.some((s) => s.topic === 'family'));
    const intro = n.sessions.find((s) => s.topic === 'intro');
    assert.ok(!intro.exercises.join(' ').includes('حدس'));
  }
});

test('R2: موضوعات بافت ایرانی با دلیل شخصیتی؛ مرحله «متأهل» متن پیش از ازدواج ندارد', () => {
  const n = buildCoupleNarrative(reza, fatemeh, 'رضا', 'فاطمه', { now: NOW });
  const areas = n.contextTopics.map((c) => c.area).join(' ');
  for (const w of ['مهریه', 'مسکن', 'مهاجرت', 'نفقه', 'نامزدی', 'دینی']) assert.ok(areas.includes(w), w);
  assert.ok(n.contextTopics.find((c) => c.area.startsWith('مهریه')).why.includes('فاطمه'));
  const m = buildCoupleNarrative(reza, fatemeh, 'رضا', 'فاطمه', { now: NOW, stage: 'married' });
  assert.ok(!m.contextTopics.some((c) => c.area.includes('نامزدی')));
  assert.ok(!allText(m).includes('پیش از ازدواج'));
});

test('R1: اعتبار «نیازمند احتیاط» الگوهای خرده‌مقیاسی را حذف و یافته‌ها را موقت می‌کند', () => {
  const a = synthByBand({ N: 'vh', E: 'a', O: 'l', A: 'vl', C: 'l' }, { N2: 26, A4: 8 }, { seed: 'r', neutral: true });
  assert.equal(a.validity.status, 'caution');
  const n = buildCoupleNarrative(a, fatemeh, 'رضا', 'فاطمه', { now: NOW });
  assert.equal(n.patterns.length, 0);
  assert.ok(n.executiveSummary[0].startsWith('احتیاط'));
  assert.ok(n.sessions.find((s) => s.topic === 'intro').goals.some((g) => g.includes('اعتبارسنجی')));
  const ind = buildIndividualNarrative(a, 'رضا', { now: NOW });
  assert.ok(ind.shadows.every((s) => s.level === 'domain'));
  assert.ok(ind.domains.every((d) => d.facets.length === 0));
});

test('R3: کدهای لاتین در متن با جداساز دوجهتی ایزوله‌اند و در نمای چاپی bdi دارند', () => {
  const ind = buildIndividualNarrative(reza, 'رضا', { now: NOW });
  const f = ind.redFlags.find((z) => z.key === 'anger');
  assert.ok(f && f.text.includes('\u2066N2\u2069'), f && f.text);
  assert.ok(!/[A-Z][0-9] = /.test(allText(ind)), 'معادله لاتین «A3 = ۳۰» نباید باشد');
  const view = fs.readFileSync(path.join(__dirname, '../../views/couples/analysis.ejs'), 'utf8');
  assert.ok(view.includes('<bdi><%= d.code %></bdi>'));
});
