'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const items = require('../../src/assessment/items');
const engine = require('../../src/assessment/engine');
const { analyzeCouple } = require('../../src/assessment/couple');
const { encryptText, decryptText, sha256, safeEqual, passwordError } = require('../../src/security');
const { toCsv } = require('../../src/utils/csv');
const { splitSql } = require('../../src/db');
const fs = require('fs');
const path = require('path');

test('بانک سؤالات: دقیقاً ۲۴۰ سؤال، ۵ عامل × ۴۸، ۳۰ خرده‌مقیاس × ۸', () => {
  assert.equal(items.BANK.length, 240);
  assert.equal(items.FACETS.length, 30);
  assert.equal(items.DOMAIN_ORDER.length, 5);
  assert.equal(items.ATTENTION_ITEMS.length, 6);

  const nums = new Set(items.BANK.map((b) => b.num));
  assert.equal(nums.size, 240);
  for (let i = 1; i <= 240; i++) assert.ok(nums.has(i), `Missing Q${i}`);

  for (const d of items.DOMAIN_ORDER) {
    assert.equal(items.BANK.filter((b) => b.domain === d).length, 48, `Domain ${d}`);
  }
  for (const f of items.FACETS) {
    assert.equal(items.BANK.filter((b) => b.facet === f.code).length, 8, `Facet ${f.code}`);
  }
});

test('کلید نمره‌گذاری دقیق: بررسی آیتم‌های معکوس و مستقیم کلیدی', () => {
  assert.equal(items.NEO_BY_CODE.get('Q001').reverse, true);  // N1: من آدم نگرانی نیستم
  assert.equal(items.NEO_BY_CODE.get('Q002').reverse, false); // E1: بیشتر افرادی را که می‌شناسم دوست دارم
  assert.equal(items.NEO_BY_CODE.get('Q024').reverse, true);  // A5: از لاف زدن بدم نمی‌آید
  assert.equal(items.NEO_BY_CODE.get('Q040').reverse, false); // C2: اشیاء را تمیز نگه می‌دارم (تصحیح تایپی PDF)
  assert.equal(items.NEO_BY_CODE.get('Q054').reverse, false); // A5: درباره خودم حرفی نزنم
  assert.equal(items.NEO_BY_CODE.get('Q131').reverse, false); // N3: خودم را سرزنش می‌کنم
  assert.equal(items.NEO_BY_CODE.get('Q211').reverse, false); // N1: افکار ترسناک
  assert.equal(items.NEO_BY_CODE.get('Q240').reverse, false); // C6: قبل از پاسخ فکر می‌کنم
});

test('بازه‌های دقیق جدول تفسیر PDF برای هر ۵ عامل', () => {
  assert.equal(items.domainBandOf('N', 42).key, 'very_low');
  assert.equal(items.domainBandOf('N', 43).key, 'low');
  assert.equal(items.domainBandOf('N', 60).key, 'average');
  assert.equal(items.domainBandOf('N', 81).key, 'high');
  assert.equal(items.domainBandOf('N', 106).key, 'very_high');
  assert.equal(items.domainBandOf('E', 105).key, 'average');
  assert.equal(items.domainBandOf('O', 114).key, 'high');
  assert.equal(items.domainBandOf('A', 130).key, 'high');
  assert.equal(items.domainBandOf('C', 159).key, 'very_high');
});

test('ترتیب درهم ضدتقلب: بدون تکرار پیاپی خرده‌مقیاس و متفاوت برای دو seed', () => {
  const s1 = engine.buildSequence('seed-partner-1', 'interleaved');
  const s2 = engine.buildSequence('seed-partner-2', 'interleaved');
  assert.equal(s1.length, 246);
  assert.equal(new Set(s1).size, 246);
  assert.notDeepEqual(s1.slice(0, 20), s2.slice(0, 20));
  const neoOnly = s1.filter((c) => items.NEO_BY_CODE.has(c));
  for (let i = 1; i < neoOnly.length; i++) {
    assert.notEqual(
      items.NEO_BY_CODE.get(neoOnly[i]).facet,
      items.NEO_BY_CODE.get(neoOnly[i - 1]).facet,
      `Consecutive facet at index ${i}`
    );
  }
});

test('نمره‌گذاری دقیق و ایزولاسیون سؤالات کنترل توجه از نمره NEO', () => {
  const responses = items.BANK.map((it) => ({
    item_code: it.code,
    choice: it.reverse ? 0 : 4, // حداکثر امتیاز در هر سؤال
    rt_ms: 3500,
  }));
  // اضافه کردن پاسخ‌های غلط عمدی در سؤالات توجه
  items.ATTENTION_ITEMS.forEach((a) => {
    responses.push({ item_code: a.code, choice: a.expected, rt_ms: 3000 });
  });
  const res = engine.scoreAssessment(responses, []);
  assert.equal(res.totalNeoAnswered, 240);
  assert.equal(res.totalAttentionAnswered, 6);
  assert.equal(res.complete, true);
  res.domains.forEach((d) => assert.equal(d.score, 192));
  res.facets.forEach((f) => assert.equal(f.score, 32));
  assert.equal(res.validity.attentionFailed, 0);
});

test('تشخیص ضدتقلب: پاسخ یکنواخت + سریع + اشتباه در توجه + رویدادهای محیط', () => {
  const responses = items.BANK.map((it) => ({ item_code: it.code, choice: 2, rt_ms: 400 }));
  items.ATTENTION_ITEMS.forEach((a) => responses.push({ item_code: a.code, choice: (a.expected + 2) % 5, rt_ms: 300 }));
  const events = Array.from({ length: 8 }, () => ({ event_type: 'visibility_hidden', severity: 'warn' }));
  const res = engine.scoreAssessment(responses, events, { proctorMode: 'strict' });
  assert.equal(res.validity.status, 'invalid');
  assert.ok(res.validity.flags.some((f) => f.code === 'ATT'));
  assert.ok(res.validity.flags.some((f) => f.code === 'RT'));
  assert.ok(res.validity.flags.some((f) => f.code === 'STR'));
  assert.ok(res.validity.flags.some((f) => f.code === 'PRC'));
});

test('تحلیل زوجین پیش از ازدواج: تشخیص ریسک مشترک N بالا و A پایین', () => {
  const make = (scores) => ({
    validity: { status: 'valid' },
    domains: items.DOMAIN_ORDER.map((c) => ({
      code: c, name: items.DOMAINS[c].name, maxScore: 192,
      score: scores[c], bandKey: items.domainBandOf(c, scores[c]).key, bandLabel: items.domainBandOf(c, scores[c]).label,
    })),
    facets: items.FACETS.map((f) => ({
      code: f.code, domain: f.domain, name: f.name, short: f.short, score: 16, bandLabel: 'متوسط',
    })),
  });
  const bad = analyzeCouple(
    make({ N: 120, E: 155, O: 140, A: 90, C: 100 }),
    make({ N: 115, E: 75, O: 80, A: 95, C: 165 }),
    'سارا', 'رضا'
  );
  assert.ok(bad.overallScore < 55);
  assert.ok(bad.risks.some((d) => d.code === 'N' && d.status === 'risk'));
  assert.ok(bad.risks.some((d) => d.code === 'A' && d.status === 'risk'));
  assert.ok(bad.counselingQuestions.length >= 3);

  const good = analyzeCouple(
    make({ N: 45, E: 115, O: 112, A: 145, C: 150 }),
    make({ N: 50, E: 118, O: 110, A: 148, C: 152 }),
    'نگار', 'امیر'
  );
  assert.ok(good.overallScore >= 85);
});

test('امنیت، رمزنگاری AES-GCM، CSV ایمن و تجزیه schema.sql', () => {
  const enc = encryptText('secret-token-123');
  assert.notEqual(enc, 'secret-token-123');
  assert.equal(decryptText(enc), 'secret-token-123');
  const parts = enc.split('.');
  const tamperedCipher = (parts[2][0] === 'A' ? 'B' : 'A') + parts[2].slice(1);
  assert.equal(decryptText(`${parts[0]}.${parts[1]}.${tamperedCipher}`), null);
  assert.equal(safeEqual('abc', 'abc'), true);
  assert.equal(safeEqual('abc', 'abd'), false);
  assert.ok(sha256('test').length === 64);
  assert.ok(passwordError('1234567890') !== null);
  assert.equal(passwordError('Clinic#2026!k'), null);
  assert.ok(toCsv(['نام'], [['=SUM(A1)']]).includes("'=SUM(A1)"));

  const sql = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'schema.sql'), 'utf8');
  const stmts = splitSql(sql);
  assert.ok(stmts.length >= 8);
  stmts.forEach((s) => assert.match(s, /^CREATE TABLE IF NOT EXISTS/i));

  // بررسی اسکیمای SQLite و مترجم SQL
  const sqliteSql = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'schema.sqlite.sql'), 'utf8');
  const sqliteStmts = splitSql(sqliteSql);
  assert.ok(sqliteStmts.length >= 8);
  const { toSqliteSql } = require('../../src/db');
  assert.ok(toSqliteSql('SELECT * FROM a WHERE x = NOW() FOR UPDATE').includes('strftime'));
  assert.ok(!toSqliteSql('SELECT * FROM a FOR UPDATE').includes('FOR UPDATE'));
  assert.ok(toSqliteSql("SELECT IF(a = 1, 'x', 'y')").includes('IIF('));
});

test('فیلتر وقفه‌های طولانی (>۳ دقیقه) از میانگین زمان پاسخ (Bug #7)', () => {
  const responses = items.BANK.map((it, i) => ({
    item_code: it.code,
    choice: 2,
    rt_ms: i === 10 ? 1800000 : 3000, // یک وقفه ۳۰ دقیقه‌ای نباید میانگین را خراب کند
  }));
  items.ATTENTION_ITEMS.forEach((a) => responses.push({ item_code: a.code, choice: a.expected, rt_ms: 2500 }));
  const res = engine.scoreAssessment(responses, []);
  assert.equal(res.validity.longPauses, 1);
  assert.equal(res.validity.avgRtMs, 3000);
});

test('بازنگری پاسخ (answer_revised) وزن جریمه صفر دارد و داده‌های نمودار گپ زوج کامل است', () => {
  const { classifyEvent, summarizeEvents } = require('../../src/services/proctor');
  const rev = classifyEvent('answer_revised');
  assert.ok(rev);
  assert.equal(rev.weight, 0);
  const sum = summarizeEvents(Array.from({ length: 15 }, () => ({ event_type: 'answer_revised', severity: 'info' })));
  assert.equal(sum.score, 0);

  const make = (scores) => ({
    validity: { status: 'valid' },
    domains: items.DOMAIN_ORDER.map((c) => ({
      code: c, name: items.DOMAINS[c].name, maxScore: 192,
      score: scores[c], bandKey: items.domainBandOf(c, scores[c]).key, bandLabel: items.domainBandOf(c, scores[c]).label,
    })),
    facets: items.FACETS.map((f, i) => ({
      code: f.code, domain: f.domain, name: f.name, short: f.short, score: i === 0 ? 28 : 16, bandLabel: 'متوسط',
    })),
  });
  const p2 = make({ N: 50, E: 110, O: 110, A: 140, C: 140 });
  p2.facets[0].score = 10; // اختلاف ۱۸ روی N1
  const cmp = analyzeCouple(make({ N: 90, E: 110, O: 110, A: 140, C: 140 }), p2, 'آوا', 'پارسا');
  assert.equal(cmp.domains[0].higher, 'p1');
  assert.equal(cmp.domains[0].absDiff, 40);
  assert.equal(cmp.facets[0].absDiff, 18);
  assert.equal(cmp.facets[0].signedDiff, 18);
  assert.equal(cmp.facets[0].status, 'gap');
  assert.ok(cmp.facets[0].domainColor);
});
