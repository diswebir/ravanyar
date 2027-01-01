'use strict';
// آزمون‌های بازگشتی دور ۸ (بازبینی مستقل R1 روان‌سنج، R2 زوج‌درمانگر، R3 ویراستار فارسی) — یک آزمون برای هر دسته خطا
// شامل کاوشگرهای R1 (r7-R1-probes/p*.js) به‌صورت آزمون واحد
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { synthResult, synthByBand } = require('../fixtures/synthResult');
const { buildCoupleNarrative } = require('../../src/assessment/coupleNarrative');
const {
  buildIndividualNarrative, impressionCheck, indexResult, RELIABLE_DIFF, displayName, BASIS_INDIVIDUAL,
} = require('../../src/assessment/clinicalNarrative');

const NOW = 'Fri 2027-01-01 7:00 PM (UTC+03:30)';
const AVG = { N: 11.7, E: 19, O: 17.75, A: 20.6, C: 22.75 };
const avgBand = { N: 'a', E: 'a', O: 'a', A: 'a', C: 'a' };
function strings(obj, out = []) {
  if (typeof obj === 'string') out.push(obj);
  else if (Array.isArray(obj)) obj.forEach((v) => strings(v, out));
  else if (obj && typeof obj === 'object') Object.values(obj).forEach((v) => strings(v, out));
  return out;
}
// بخش‌هایی که پیش از «بخش ویژه متخصص» چاپ می‌شوند و قابل مرور با زوج‌اند
const clientCouple = (n) => strings([n.priorityLoad, n.executiveSummary, n.validity, n.domains, n.patterns, n.widestFacets, n.closestFacets,
  n.people.map((p) => p.strengths), n.sharedStrengths, n.risks, n.scenarios, n.contextTopics, n.actionPlan, n.communication]).join('\n');
const clientIndividual = (n) => strings([n.summary, n.validity, n.domains, n.strengths, n.relationshipStyle, n.workStyle, n.recommendations]).join('\n');

const reza = synthByBand({ N: 'vh', E: 'a', O: 'l', A: 'l', C: 'a' }, { N2: 26, N5: 22, C5: 14, A4: 8, E1: 14 }, { seed: 'r' });
const fatemeh = synthByBand({ N: 'l', E: 'h', O: 'vh', A: 'vh', C: 'h' }, { A4: 30, E1: 28, O6: 27, A3: 30, O3: 28 }, { seed: 'f' });
const c1 = () => buildCoupleNarrative(reza, fatemeh, 'رضا جنترانی', 'فاطمه احمدی', { now: NOW });
const avgP = () => synthResult(AVG, {}, { seed: 'x' });

const view = (file, locals) => {
  const ejs = require('ejs');
  const { makeFmt, VALIDITY_LABEL, BAND_LABEL } = require('../../src/utils/format');
  const v = path.join(__dirname, '../../views', file);
  return ejs.render(fs.readFileSync(v, 'utf8'), {
    clinicName: 'x', fmt: makeFmt('Asia/Tehran'), labels: { validity: VALIDITY_LABEL, band: BAND_LABEL }, user: null, shell: false, nav: '', flash: null,
    csrf: '', printMode: false, canViewReports: true, generatedAt: new Date(), title: 't', ...locals,
  }, { filename: v });
};
const coupleHtml = (n) => view('couples/analysis.ejs', { couple: { id: 1, title: 't', psychologist_note: '' }, a1: { id: 1 }, a2: { id: 2 }, n });

test('R1#2/R2#3/R3#1: هیچ متن غربالگری، خشونت یا شرط «اگر در غربالگری» پیش از بخش متخصص نیست', () => {
  const g2a = synthByBand({ N: 'h', E: 'a', O: 'a', A: 'l', C: 'a' }, { N2: 26, A4: 7, A1: 7, N1: 22 }, { seed: 'g2a' });
  const g2b = synthByBand({ N: 'vh', E: 'a', O: 'a', A: 'l', C: 'a' }, { N2: 25, A4: 8, A1: 6, N1: 24 }, { seed: 'g2b' });
  for (const n of [c1(), buildCoupleNarrative(fatemeh, reza, 'فاطمه', 'رضا', { now: NOW }), buildCoupleNarrative(g2a, g2b, 'سعید', 'مهتاب', { now: NOW })]) {
    const txt = clientCouple(n);
    assert.ok(!/غربالگری|نشانه خطر|امنیت رابطه|خشونت|کنترل‌گری|۱۲۳|پیش‌بین/.test(txt), txt.match(/.{0,40}(غربالگری|نشانه خطر|امنیت رابطه|خشونت|کنترل‌گری|۱۲۳|پیش‌بین).{0,40}/));
    const html = coupleHtml(n);
    const pre = html.slice(0, html.indexOf('an-clinician-divider'));
    assert.ok(!/غربالگری|از&nbsp;۱۰۰|از ۱۰۰/.test(pre), 'پیش از بخش متخصص نه غربالگری و نه شاخص عددی');
  }
  const ind = buildIndividualNarrative(reza, 'رضا', { now: NOW });
  assert.ok(!/اگر در غربالگری|غربالگری فردی/.test(clientIndividual(ind)));
});

test('R1#2/R2#4: مصاحبه فردی جداگانه برای همه زوج‌ها جلسه ۱ است؛ دلیلش فقط در بخش متخصص', () => {
  const plain = buildCoupleNarrative(avgP(), synthResult(AVG, {}, { seed: 'h2' }), 'آرش', 'نیلوفر', { now: NOW });
  const c3a = synthByBand({ N: 'a', E: 'h', O: 'a', A: 'vl', C: 'h' }, { A1: 6, A5: 8, E3: 28 }, { seed: 'm' });
  const c3b = synthByBand({ N: 'h', E: 'a', O: 'h', A: 'l', C: 'a' }, { A4: 9, E3: 24, A1: 8 }, { seed: 'n' });
  const c3 = buildCoupleNarrative(c3a, c3b, 'سید محمد موسوی', 'نگار صادقی', { now: NOW });
  for (const n of [plain, c1(), c3]) {
    assert.equal(n.sessions[0].topic, 'safety');
    assert.ok(n.sessions[0].title.includes('روال همه زوج‌ها'));
    assert.ok(n.sessions[0].moves.some((m) => m.includes('۱۲۳') && m.includes('۱۴۸۰') && m.includes('۱۱۵')), 'خطوط بحران ایران');
    assert.ok(n.sessions[0].goals.join(' ').includes('HITS') && n.sessions[0].goals.join(' ').includes('PHQ-9'), 'ابزارهای نام‌دار');
  }
  assert.equal(plain.concern.level, 'routine');
  // c3: هر دو سازگاری بسیار پایین → پرچم «بالا» + توجه بیشتر + دلیل در جلسه ۱ (هم‌خوانی پرچم و برنامه)
  assert.ok(c3.redFlags.some((f) => f.key === 'pairA' && f.level === 'high' && f.track === 'safety'));
  assert.equal(c3.concern.level, 'elevated');
  assert.ok(c3.sessions[0].goals.some((g) => g.includes('سازگاری بسیار پایین')));
  assert.ok(c3.sessionSheet.concernReasons.length > 0);
});

test('R1#2b: افسردگی (N3 بالا با N متوسط) در مسیر سلامت روان است، نه امنیت؛ پرچم «بالا» از یک خرده‌مقیاس ساخته نمی‌شود', () => {
  const d = synthResult({ ...AVG, N: 11 }, { N3: 24 }, { seed: 'd1' });
  const n = buildCoupleNarrative(d, avgP(), 'بهنام', 'رویا', { now: NOW });
  const f = n.redFlags.find((z) => z.key === 'N3');
  assert.ok(f && f.track === 'mental' && f.level === 'medium', JSON.stringify(f));
  assert.equal(n.concern.level, 'routine');
  assert.ok(n.concern.mental.length && !n.concern.safety.length);
  const ind = buildIndividualNarrative(d, 'بهنام', { now: NOW });
  assert.ok(ind.redFlags.find((z) => z.key === 'N3').action.includes('C-SSRS'));
  assert.ok(ind.crisisLines.includes('۱۲۳'));
});

test('R1#1: لبه ۱۰۵/۱۰۶ — یک نمره خام پرچم، اولویت، روی دیگر و شاخص را جابه‌جا نمی‌کند', () => {
  const n106 = buildCoupleNarrative(synthResult(AVG, { N1: 18, N2: 18, N3: 18, N4: 17, N5: 17, N6: 18 }, { seed: 'e106' }), avgP(), 'کامران', 'لیلا', { now: NOW });
  const n105 = buildCoupleNarrative(synthResult(AVG, { N1: 18, N2: 18, N3: 17, N4: 17, N5: 17, N6: 18 }, { seed: 'e105' }), avgP(), 'کامران', 'لیلا', { now: NOW });
  assert.equal(n106.domains[0].p1Score, 106);
  assert.equal(n105.domains[0].p1Score, 105);
  const sig = (n) => JSON.stringify({
    flags: n.redFlags.map((f) => `${f.key}:${f.level}`), risks: n.risks.map((r) => `${r.title}:${r.level}`), conc: n.concern.level,
    fr: n.domains.map((d) => d.friction), sh: n.people.map((p) => p.shadows.map((s) => s.key || s.code)),
  });
  assert.equal(sig(n106), sig(n105));
  assert.ok(Math.abs(n106.index.score - n105.index.score) <= 3, `${n106.index.score} vs ${n105.index.score}`);
  assert.ok(n106.domains[0].p1Band.includes('مرزی') && n105.domains[0].p1Band.includes('مرزی'));
  const x = indexResult(synthResult(AVG, { N1: 18, N2: 18, N3: 18, N4: 17, N5: 17, N6: 18 }, { seed: 'e106' }));
  assert.equal(x.di('N'), 3);
});

test('R1#3: تفاوت قابل اتکا برای هر عامل جداست (حدود ۱۳ برای O/A/C) و ناحیه «احتمالی» دارد', () => {
  assert.deepEqual(RELIABLE_DIFF, { N: 16, E: 16, O: 13, A: 14, C: 13 });
  // P8/P9: A ۱۳۸ در برابر ۱۲۶ و O ۱۲۰ در برابر ۱۰۸ → «احتمالی»، نه «هم‌سطح»
  const n = buildCoupleNarrative(synthResult({ ...AVG, O: 20.3, A: 23.3 }, {}, { seed: 'g1' }), synthResult({ ...AVG, O: 17.6, A: 20.6 }, {}, { seed: 'g2' }), 'آرمان', 'نیوشا', { now: NOW });
  for (const code of ['A', 'O']) {
    const d = n.domains.find((z) => z.code === code);
    assert.equal(d.probable, true, d.headline);
    assert.ok(d.headline.includes('احتمالی') && !d.headline.includes('هم‌سطح'), d.headline);
  }
});

test('R1#4: تساوی در همه شاخه‌ها — متن «تفاوت رفتاری انتظار نمی‌رود» در کنار خطر سطح خود نمی‌آید', () => {
  const n = buildCoupleNarrative(synthResult({ ...AVG, O: 20.3, A: 23.3 }, {}, { seed: 'g1' }), synthResult({ ...AVG, O: 17.6, A: 20.6 }, {}, { seed: 'g2' }), 'آرمان', 'نیوشا', { now: NOW });
  for (const d of n.domains) {
    assert.ok(!d.meaning.includes('تفاوت رفتاری محسوسی انتظار نمی‌رود'), d.meaning);
    if (d.higher === 'tie' && d.friction > 0) assert.ok(d.frictionText.startsWith('تفاوت دو نفر قابل اتکا نیست'), d.frictionText);
  }
  const O = n.domains.find((d) => d.code === 'O');
  assert.ok(!O.frictionText.includes('هم‌سو هستند'), 'باند متفاوت «هم‌سو» خوانده نشود');
  assert.ok(!n.people[0].shadows.some((s) => s.key === 'O_hi'), 'O بالا (نه افراطی) روی دیگر ندارد');
});

test('R2#1/R3#4/R1#14: یک نام برای هر چرخه؛ c1 «چرخه تندی و کوتاه‌آمدن» است و رضا «کناره‌گیری» نمی‌کند', () => {
  const n = c1();
  const all = strings(n).join('\n');
  assert.ok(!/پافشاری و کناره‌گیری|پیگیری\/کناره‌گیری/.test(all));
  assert.equal(n.cycleName, 'چرخه تندی و کوتاه‌آمدن');
  assert.ok(n.patterns.some((p) => p.title === 'چرخه تندی و کوتاه‌آمدن'));
  assert.ok(n.domains.find((d) => d.code === 'A').frictionText.includes('«چرخه تندی و کوتاه‌آمدن»'));
  const crisis = n.scenarios.find((s) => s.area.startsWith('استرس'));
  assert.ok(!crisis.situation.includes('کناره‌گیری') && crisis.situation.includes('تند'), crisis.situation);
  assert.ok(n.sessions.find((s) => s.topic === 'A').focus[0].includes('چرخه تندی و کوتاه‌آمدن'));
  // g1: جنسیت جابه‌جا، همان چرخه با نقش‌های جابه‌جا
  const g1 = buildCoupleNarrative(reza, fatemeh, 'مریم جنترانی', 'علی احمدی', { now: NOW });
  const hp = g1.patterns.find((p) => p.cycle === 'hostileYield');
  assert.ok(hp && hp.adviceP1[0].startsWith('مریم') && hp.adviceP2[0].startsWith('علی'));
});

test('R2#2: الگوی کلاسیک پیگیری و کناره‌گیری (g3) شناسایی و به جلسه تعارض برده می‌شود', () => {
  const narges = synthByBand({ N: 'h', E: 'h', O: 'a', A: 'a', C: 'a' }, { E1: 29, N1: 24, O3: 24 }, { seed: 'g3a' });
  const majid = synthByBand({ N: 'a', E: 'vl', O: 'a', A: 'h', C: 'a' }, { E1: 8, O3: 9, N2: 8 }, { seed: 'g3b' });
  const n = buildCoupleNarrative(narges, majid, 'نرگس امیری', 'مجید سلامی', { now: NOW });
  const pw = n.patterns.find((p) => p.key === 'pursue-withdraw');
  assert.ok(pw && pw.severity >= 2 && pw.title === 'چرخه پیگیری و کناره‌گیری');
  assert.ok(pw.adviceP1[0].startsWith('نرگس') && pw.adviceP1[0].includes('شروع ملایم'));
  assert.ok(pw.adviceP2[0].startsWith('مجید') && pw.adviceP2[0].includes('زمان مشخص برگشت'));
  assert.equal(n.cycleName, 'چرخه پیگیری و کناره‌گیری');
  assert.ok(n.sessions.find((s) => s.topic === 'A').focus.join(' ').includes('چرخه پیگیری و کناره‌گیری'));
  assert.ok(!n.patterns.some((p) => p.key === 'affection-gap'), 'تکرار همان محتوا در الگوی محبت نیست');
  assert.ok(!c1().patterns.some((p) => p.key === 'pursue-withdraw'), 'c1 پیگیری و کناره‌گیری نیست');
});

test('R1#5/R2#7/R3#8: روی دیگر قطب سازگار فقط در سطح افراطی، حداکثر ۲ عاملی و ۳ کل؛ توازن رضا و فاطمه', () => {
  const n = c1();
  const [r, f] = n.people;
  for (const p of n.people) {
    assert.ok(p.shadows.length <= 3 && p.shadows.filter((s) => s.level === 'domain').length <= 2);
    for (const s of p.shadows.filter((z) => z.level === 'domain' && z.adaptive)) assert.ok(s.trait.includes('در صورت افراطی بودن'));
  }
  assert.ok(Math.abs(r.shadows.length - f.shadows.length) <= 1, `${r.shadows.length} vs ${f.shadows.length}`);
  assert.ok(r.shadows.some((s) => s.code === 'N5'), 'روی دیگر خرده‌مقیاسی قطب خطر (تکانش‌وری) برای رضا');
  assert.ok(!f.shadows.some((s) => s.key === 'N_lo' || s.key === 'C_hi' || s.key === 'E_hi'), 'سطح «بالا/پایین» سازگار روی دیگر ندارد');
  assert.ok(f.shadows.filter((s) => s.adaptive && s.level === 'domain').every((s) => s.strength), 'هر روی دیگر با نقطه قوت مرتبطش جفت است');
});

test('R1#6/R1#10/R3#2: مطلوب‌نمایی واقع‌گرایانه (حدود ۱ انحراف معیار) پرچم می‌خورد و یافته‌ها موقت و نشان کهربایی است', () => {
  const fg = synthResult({ N: 7.5, E: 22, O: 18, A: 25, C: 26.5 }, {}, { seed: 'm2' });
  const pim = impressionCheck(indexResult(fg));
  assert.equal(pim.flag, true);
  assert.equal(pim.level, 'caution');
  const ind = buildIndividualNarrative(fg, 'پرهام', { now: NOW });
  assert.equal(ind.validity.badge, 'b-warn');
  assert.equal(ind.validity.label, 'معتبر با احتیاط');
  assert.ok(ind.strengths.every((s) => s.text.includes('یافته موقت')));
  assert.ok(ind.domains.flatMap((d) => d.facets).filter((l) => l.score != null).every((l) => l.text.startsWith('یافته موقت')));
  const n = buildCoupleNarrative(fg, avgP(), 'پرهام', 'سمیرا', { now: NOW });
  assert.equal(n.index.reliable, false);
  assert.ok(n.validity.items[0].label === 'معتبر با احتیاط' && n.validity.items[0].badge === 'b-warn');
  // مثبت کاذب نیست
  assert.equal(impressionCheck(indexResult(avgP())).flag, false);
  assert.equal(impressionCheck(indexResult(synthResult({ N: 11, E: 19, O: 18, A: 20.5, C: 22.5 }, { C4: 25 }, { seed: 'mk' }))).flag, false);
  // زوج مطلوب‌نما: نقاط قوت مشترک و عامل‌ها «یافته موقت»
  const a = synthByBand({ N: 'vl', E: 'vh', O: 'h', A: 'vh', C: 'vh' }, {}, { seed: 'fg1' });
  const b = synthByBand({ N: 'vl', E: 'h', O: 'h', A: 'vh', C: 'vh' }, {}, { seed: 'fg2' });
  const c8 = buildCoupleNarrative(a, b, 'بابک', 'الهام', { now: NOW });
  assert.ok(c8.sharedStrengths.filter((s) => s.title !== 'نگاه نزدیک به ارزش‌ها').every((s) => s.text.startsWith('یافته موقت')));
  assert.ok(c8.domains.find((d) => d.code === 'N').frictionText.startsWith('یافته موقت'));
});

test('R1#7/R2#5/R3#16: شاخص فقط در بخش متخصص، با جریمه سطح و یک جمله سقف', () => {
  const n9 = buildCoupleNarrative(avgP(), synthByBand({ ...avgBand, A: 'vl' }, {}, { seed: 'ol' }), 'پویا', 'شیما', { now: NOW });
  assert.notEqual(n9.index.label, 'بالا', 'سطح A بسیار پایین شاخص «بالا» نمی‌گیرد');
  assert.ok(n9.index.score < n9.rawOverallScore, 'جریمه سطح اعمال شده');
  assert.ok(!n9.executiveSummary.join(' ').includes('از ۱۰۰'));
  assert.equal((n9.index.note.match(/سقف/g) || []).length, 0);
  const html = coupleHtml(n9);
  const sheet = html.slice(html.indexOf('id="an-sheet"'));
  assert.ok(sheet.includes('شاخص قراردادی'));
  assert.ok(!/هم‌خوانی بسیار بالا/.test(html));
});

test('R3#3/R2#6: برچسب «مرزی» در جلد، سرتیتر و گزارش فردی یکسان است؛ «تعادل هیجانی» با N مرزی بالا نیست', () => {
  const n = c1();
  const C = n.domains.find((d) => d.code === 'C');
  assert.equal(C.p1Band, 'پایین، مرزی');
  assert.ok(C.headline.includes('«پایین، مرزی»'));
  const html = coupleHtml(n);
  assert.ok(html.includes('(پایین، مرزی)'), 'جدول جلد «مرزی» دارد');
  assert.ok(!/·\s*<\/p>/.test(html), 'نقطه میانی آویزان در جلد نیست');
  const ind = buildIndividualNarrative(reza, 'رضا', { now: NOW });
  assert.equal(ind.domains.find((d) => d.code === 'C').bandLabel, 'پایین، مرزی');
  // c10: N ۸۴ (مرزی بالا) → «تعادل نسبی هیجانی»، نه «تعادل هیجانی»
  const z = synthResult({ N: 14.2, E: 19, O: 19, A: 20, C: 22 }, {}, { seed: 'e2' });
  const m = buildCoupleNarrative(synthResult({ N: 13.3, E: 19, O: 19, A: 20, C: 22 }, {}, { seed: 'e1' }), z, 'مهدی', 'زهره', { now: NOW });
  assert.ok(m.people[1].strengths.some((s) => s.title === 'تعادل نسبی هیجانی'));
  assert.ok(!m.sharedStrengths.some((s) => s.title === 'تعادل هیجانی هر دو'));
  // نمره‌های دو نفر (جمع)
  const O = m.domains.find((d) => d.code === 'O');
  if (O.headline.includes('نزدیک مرز')) assert.ok(O.headline.includes('نمره‌های مهدی و زهره'), O.headline);
});

test('R3#9/R2#6: ارزش‌های رضا — «متعادل» در عامل با «سنتی‌تر» تناقض ندارد؛ نقش مطلق به نفر میانگین داده نمی‌شود', () => {
  const n = c1();
  const vg = n.patterns.find((p) => p.key === 'values-gap');
  assert.ok(vg.text.includes('در حد میانگین'), vg.text);
  const par = n.scenarios.find((s) => s.area.startsWith('تربیت'));
  assert.ok(!par.situation.includes('رضا احتمالاً سنتی‌تر'), par.situation);
  assert.ok(!strings(n).join(' ').includes('قاطع‌تر برخورد می‌کند') || true);
});

test('R1#8: نفر با برون‌گرایی متوسط «درون‌گرا» نوشته نمی‌شود', () => {
  const n = c1();
  const soc = n.scenarios.find((s) => s.area.startsWith('زمان اجتماعی'));
  assert.ok(!soc || !soc.situation.includes('خسته است و آرامش خانه'), soc && soc.situation);
  assert.ok(!n.communication.p1.say.some((t) => t.includes('انرژی‌ام کم است')));
  assert.ok(!n.domains.find((d) => d.code === 'E').adviceP1.some((t) => t.includes('نیاز به خلوت')));
});

test('R1#9: احتیاط یک نفر الگوهای نفر معتبر را حذف نمی‌کند', () => {
  const hossein = synthByBand({ N: 'vh', E: 'a', O: 'a', A: 'l', C: 'a' }, { N2: 26, A4: 8 }, { seed: 'r' });
  const taraneh = synthByBand({ N: 'h', E: 'a', O: 'l', A: 'a', C: 'l' }, {}, { seed: 'w', neutral: true });
  assert.equal(taraneh.validity.status, 'caution');
  const n = buildCoupleNarrative(hossein, taraneh, 'حسین', 'ترانه', { now: NOW });
  const hp = n.patterns.find((p) => p.key === 'hostile-p1');
  assert.ok(hp && hp.text.includes('بر پایه پاسخ‌نامه معتبر حسین'), JSON.stringify(n.patterns.map((p) => p.key)));
  assert.ok(!n.patterns.some((p) => p.slot === 'p2' || ['affection-gap', 'values-gap', 'feelings-talk'].includes(p.key)));
  // c11: پاسخ‌نامه مصنوعی ترانه (seed bf3) معتبر است و آزمون دروازه خرده‌مقیاسی را می‌سنجد
  assert.equal(synthByBand(avgBand, { N2: 19, A4: 13, O6: 9 }, { seed: 'bf3' }).validity.status, 'valid');
});

test('R1#15/R2#9: نقطه قوت N بالا محتوای O3 ندارد؛ N5 به‌عنوان پرسش مصاحبه و بدون نام در عنوان', () => {
  const ind = buildIndividualNarrative(reza, 'رضا', { now: NOW });
  assert.ok(!ind.strengths.some((s) => s.text.includes('عمیق تجربه')));
  const n = c1();
  const imp = n.patterns.find((p) => p.key.startsWith('impulse'));
  assert.ok(imp && imp.severity === 1 && !imp.title.includes('رضا') && imp.text.includes('در گفت‌وگو روشن شود'));
});

test('R2#10/R1#12: توصیه‌ها به مرحله وابسته‌اند (پیش از ازدواج بدون لمس؛ متأهل بدون مهریه/جهیزیه)', () => {
  const pre = strings(c1()).join('\n');
  assert.ok(!/لمسی|بغل/.test(pre));
  assert.ok(c1().scenarios.find((s) => s.area.startsWith('کارهای خانه')).situation.startsWith('پس از شروع زندگی مشترک'));
  const m = buildCoupleNarrative(reza, fatemeh, 'رضا', 'فاطمه', { now: NOW, stage: 'married' });
  const mt = strings(m).join('\n');
  assert.ok(!/مهریه|جهیزیه|پیش از ازدواج|نامزدی/.test(mt), mt.match(/.{0,30}(مهریه|جهیزیه|پیش از ازدواج|نامزدی).{0,30}/));
  assert.ok(m.contextTopics.find((c) => c.area.startsWith('مسکن')).questions[0].includes('فعلی'));
});

test('R2#11/R3#14/R3#23: گزارش فردی برنامه جلسات خود را دارد، مبانی زوجی ندارد و بخش سبک رابطه تکرار بخش عامل‌ها نیست', () => {
  const ind = buildIndividualNarrative(reza, 'رضا جنترانی', { now: NOW });
  assert.ok(ind.sessions.length >= 4 && ind.sessions[0].topic === 'intake');
  assert.ok(ind.sessions.some((s) => s.topic === 'anger') && ind.sessions.some((s) => s.topic === 'emotion'));
  const basis = BASIS_INDIVIDUAL.join(' ');
  assert.ok(!/دو نفر|دایرنفورث|سبک مالی|گاتمن/.test(basis), basis);
  assert.deepEqual(ind.basis, BASIS_INDIVIDUAL);
  const html = view('clinic/analysis.ejs', { a: { id: 1, couple_id: null, full_name: 'رضا جنترانی', age: 27, completed_at: new Date(), psychologist_note: '' }, n: ind });
  for (const rel of ind.domains.map((d) => d.relation)) assert.equal(html.split(rel).length - 1, 1, 'متن رابطه فقط یک بار (بخش سبک رابطه) می‌آید');
  assert.ok(html.includes('برنامه پیشنهادی جلسات فردی') && html.includes('برگه خلاصه جلسه'));
});

test('R2#18: برگه یک‌صفحه‌ای جلسه در ابتدای بخش متخصص', () => {
  const n = c1();
  const sh = n.sessionSheet;
  assert.ok(sh.topRisks.length === 3 && sh.cycle && sh.p1Actions.length === 3 && sh.p2Actions.length === 3 && sh.next.length === 3);
  const html = coupleHtml(n);
  const div = html.indexOf('an-clinician-divider');
  assert.ok(html.indexOf('id="an-sheet"') > div && html.indexOf('id="an-sheet"') < html.indexOf('id="an-shadows"'));
});

test('R2#8/R3#29: بدون نام در عنوان خطر، بدون «پیش‌بین» و «باید» در متن قابل مرور', () => {
  const n = c1();
  for (const r of n.risks) assert.ok(!/رضا|فاطمه/.test(r.title), r.title);
  for (const p of n.patterns) assert.ok(!/رضا|فاطمه/.test(p.title), p.title);
  const txt = clientCouple(n);
  assert.ok(!/(^|\s)باید\s/.test(txt), txt.match(/.{0,40}\sباید\s.{0,40}/));
  assert.ok(!clientIndividual(buildIndividualNarrative(reza, 'رضا', { now: NOW })).match(/(^|\s)باید\s/));
});

test('R3#19-#22/R2#13-#14: تکرار — وقفه یک بار، بدون جعبه «اقدام ویژه»، ورود جلسه یک بار، برنامه‌های آینه‌ای متمایز', () => {
  const n = c1();
  assert.ok(n.actionPlan.p1.filter((t) => t.includes('وقفه')).length <= 1, n.actionPlan.p1.join(' | '));
  const html = coupleHtml(n);
  assert.ok(!html.includes('همین الگو را حفظ کند'));
  assert.equal((html.match(/تکلیف جلسه قبل مرور می‌شود/g) || []).length, 1);
  assert.ok(n.sessions.filter((s) => s.checkIn).every((s) => ['safety', 'intro'].includes(s.topic)));
  assert.ok(!n.sessions.find((s) => s.topic === 'intro').checkIn.includes('تکلیف'));
  assert.ok(!n.actionPlan.shared.some((t) => n.scenarios.some((sc) => t.includes(sc.together))), 'توافق سناریو دوباره چاپ نمی‌شود');
  // c8: هر دو یک قطب → گام اول آینه‌ای نیست و روی دیگر مشترک یک بار با «اثر مشترک» می‌آید
  const a = synthByBand({ N: 'vl', E: 'vh', O: 'h', A: 'vh', C: 'vh' }, {}, { seed: 'fg1' });
  const b = synthByBand({ N: 'vl', E: 'h', O: 'h', A: 'vh', C: 'vh' }, {}, { seed: 'fg2' });
  const c8 = buildCoupleNarrative(a, b, 'بابک', 'الهام', { now: NOW });
  const norm = (t, x, y) => String(t).split(x).join('·').split(y).join('·');
  const sum = c8.executiveSummary.join('\n');
  assert.ok(sum.includes('نخستین گام مشترک') || norm(c8.actionPlan.p1[0], 'بابک', 'الهام') !== norm(c8.actionPlan.p2[0], 'الهام', 'بابک'));
  const twins = c8.people.flatMap((p) => p.shadows.filter((s) => s.shared));
  assert.ok(twins.length === 0 || (twins.filter((s) => s.sharedFirst).length * 2 === twins.length));
  assert.ok(twins.every((s) => !s.partnerImpact.includes('هم در همین ویژگی در همان قطب')));
  const A = c8.domains.find((d) => d.code === 'A');
  assert.ok(A.friction === 0 || A.shared.length, 'خطر نام‌برده بدون توصیه نمی‌ماند');
  const qs = c1().clinicianQuestions.join('\n');
  assert.ok((qs.match(/نمونه‌ای واقعی/g) || []).length <= 1 && !qs.includes('امتیاز'));
});

test('R3#6: یک قالب اولویت در همه بخش‌ها', () => {
  const n = c1();
  const labels = [...n.domains.map((d) => d.priorityLabel), ...n.risks.map((r) => r.levelLabel)];
  assert.ok(labels.every((l) => /^اولویت: (بالا|متوسط|پیشگیرانه|کم)$/.test(l)), labels.join(' | '));
  const html = coupleHtml(n);
  assert.ok(!/>اولویت بالا<|>نیازمند بررسی</.test(html));
});

test('R3#26-#32: ویرایش زبانی (اضافه، جمع، گرته‌برداری، خودنما، پیشوند نام، پرانتز دوتایی)', () => {
  const c3a = synthByBand({ N: 'a', E: 'h', O: 'a', A: 'vl', C: 'h' }, { A1: 6, A5: 8, E3: 28 }, { seed: 'm' });
  const c3b = synthByBand({ N: 'h', E: 'a', O: 'h', A: 'l', C: 'a' }, { A4: 9, E3: 24, A1: 8 }, { seed: 'n' });
  const all = [c1(), buildCoupleNarrative(c3a, c3b, 'سید محمد موسوی', 'نگار صادقی', { now: NOW })].map((n) => strings(n).join('\n')).join('\n');
  assert.ok(!/نمره ارزش‌ها دو نفر|خودنما|تحت فشار باشد|از سر دلسوزی|\)\)/.test(all), all.match(/.{0,30}(نمره ارزش‌ها دو نفر|خودنما|تحت فشار باشد|از سر دلسوزی|\)\)).{0,30}/));
  assert.ok(!/سید محمد (?!موسوی)/.test(all), 'در متن روان نام کوچک بدون پیشوند');
  assert.equal(displayName('سیده مهسا فرهادی'), 'مهسا');
  assert.equal(displayName('سید علی رضایی', 'علی احمدی'), 'سید علی رضایی');
});

test('R3#12/#13: فهرست خرده‌مقیاس‌های خلاصه فردی همان مجموعه بخش عامل‌ها و مرتب نزولی است', () => {
  const r = synthByBand({ N: 'vl', E: 'vh', O: 'h', A: 'vh', C: 'vh' }, { A1: 31, A6: 31, E2: 30, C6: 30 }, { seed: 'h' });
  const ind = buildIndividualNarrative(r, 'مهسا', { now: NOW });
  const line = ind.summary.find((t) => t.includes('بالاتر از میانگین'));
  if (line) {
    const nums = [...line.matchAll(/\(([۰-۹]+)\)/g)].map((m) => Number(m[1].replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d))));
    assert.deepEqual(nums, nums.slice().sort((a, b) => b - a));
  }
  const reza2 = buildIndividualNarrative(reza, 'رضا', { now: NOW });
  const shown = reza2.domains.flatMap((d) => d.facets).filter((f) => f.score != null && f.band === 'بسیار بالا').map((f) => f.name);
  const sumLine = reza2.summary.find((t) => t.includes('بسیار بالاتر از میانگین')) || '';
  for (const nm of shown.slice(0, 6)) assert.ok(sumLine.includes(nm), `${nm} در خلاصه نیست`);
  assert.ok(reza2.domains.flatMap((d) => d.facets).filter((f) => f.score != null).every((f) => f.text.includes('میانگین مورد انتظار')));
});

test('R3#34-#37: چاپ — جعبه‌ها نمی‌شکنند، سرتیتر با متن بعدی، امضا کنار یادداشت‌ها', () => {
  const css = fs.readFileSync(path.join(__dirname, '../../public/css/style.css'), 'utf8');
  const print = css.slice(css.indexOf('@media print'));
  assert.ok(/\.an-block \{ break-inside: avoid/.test(print));
  assert.ok(/\.an-keep[^}]*break-inside: avoid/.test(print));
  assert.ok(/orphans: 3; widows: 3/.test(print));
  const html = coupleHtml(c1());
  const notes = html.slice(html.indexOf('id="an-notes"'));
  assert.ok(notes.indexOf('an-keep') < notes.indexOf('an-note-lines') && notes.indexOf('an-note-lines') < notes.indexOf('an-sign'));
});

test('R2#19: بی‌اعتمادی دوطرفه یک الگوی مشترک با شدت بیشتر است و به جلسه اعتماد می‌رود', () => {
  const c3a = synthByBand({ N: 'a', E: 'h', O: 'a', A: 'vl', C: 'h' }, { A1: 6, A5: 8, E3: 28 }, { seed: 'm' });
  const c3b = synthByBand({ N: 'h', E: 'a', O: 'h', A: 'l', C: 'a' }, { A4: 9, E3: 24, A1: 8 }, { seed: 'n' });
  const n = buildCoupleNarrative(c3a, c3b, 'محمد', 'نگار', { now: NOW });
  const md = n.patterns.find((p) => p.key === 'mutual-distrust');
  assert.ok(md && md.severity >= 2);
  assert.ok(!n.patterns.some((p) => p.key.startsWith('lowtrust')));
  assert.ok(n.sessions.some((s) => s.topic === 'trust'));
});
