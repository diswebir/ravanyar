'use strict';
/**
 * tests/bank.test.js — سرویس بانک سوال (server/services/bank.js).
 * پوشش: تجزیه CSV (نقل‌قول/BOM)، نرمال‌سازی ردیف‌های ایمپورت و کش بانک.
 */
const test = require('node:test');
const assert = require('node:assert');
const bank = require('../server/services/bank');
const { bank: mkBank } = require('./helpers/bank');
const B = mkBank();

// ---------- ۱) تجزیه CSV ایمپورت بانک ----------
test('splitCsv: نقل‌قول، کام درون متن، و گیومه دوتایی', () => {
  assert.deepStrictEqual(bank.splitCsv('a,b,c'), ['a', 'b', 'c']);
  assert.deepStrictEqual(bank.splitCsv('a,"b,c",d'), ['a', 'b,c', 'd']);
  assert.deepStrictEqual(bank.splitCsv('a,"say ""hi""",b'), ['a', 'say "hi"', 'b']);
  assert.deepStrictEqual(bank.splitCsv('""'), ['']);
  assert.deepStrictEqual(bank.splitCsv('یک,دو'), ['یک', 'دو']);
  assert.deepStrictEqual(bank.splitCsv('x,,y'), ['x', '', 'y']);
  assert.deepStrictEqual(bank.splitCsv('a,"multi word, text"'), ['a', 'multi word, text']);
});

test('parseCsv: سطر اول = سرستون، خطوط خالی حذف', () => {
  const rows = bank.parseCsv('code,text,a\nX1,"hello, world",1.2\nX2,"say ""hi""",2\n\n');
  assert.strictEqual(rows.length, 2);
  assert.deepStrictEqual(Object.keys(rows[0]), ['code', 'text', 'a']);
  assert.strictEqual(rows[0].text, 'hello, world');
  assert.strictEqual(rows[1].text, 'say "hi"');
  assert.strictEqual(rows[1].a, '2');
});

test('parseCsv: BOM، خط ویندوزی، و فضای اضافی', () => {
  const rows = bank.parseCsv('\uFEFFcode , text \r\nN91,  متن نمونه  \r\n');
  assert.strictEqual(rows.length, 1);
  assert.ok('code' in rows[0] && 'text' in rows[0], 'سرستون‌ها trim شده‌اند: ' + JSON.stringify(rows[0]));
  assert.strictEqual(rows[0].text, 'متن نمونه');
});

test('parseCsv: ورودی خالی و فقط سرستون', () => {
  assert.deepStrictEqual(bank.parseCsv(''), []);
  assert.deepStrictEqual(bank.parseCsv('\n \n'), []);
  assert.deepStrictEqual(bank.parseCsv('code,text'), []);
});

test('parseCsv: سطر کوتاه‌تر از سرستون → مقدار خالی (نه undefined)', () => {
  const rows = bank.parseCsv('code,text,a,b\nN92,متن');
  assert.strictEqual(rows.length, 1);
  assert.strictEqual(rows[0].a, '');
  assert.strictEqual(rows[0].b, '');
});

// ---------- ۲) قرارداد سرویس بانک ----------
test('bank: متد public و کش‌پذیر است', () => {
  assert.strictEqual(typeof bank.load, 'function');
  assert.strictEqual(typeof bank.clear, 'function');
  bank.clear();
  bank.clear('1');
});

test('bank: ساختار درون‌حافظه‌ای با ساختار load یکسان است', () => {
  const keys = ['test', 'byCode', 'normal', 'attention', 'sd', 'domains', 'scale', 'norms', 'facets', 'engine'];
  for (const k of keys) assert.ok(k in B, 'کلید ' + k + ' در بانک نیست');
  assert.strictEqual(B.normal.length, 250);
  assert.strictEqual(B.attention.length, 3);
  assert.strictEqual(B.sd.length, 14);
  assert.strictEqual(B.byCode.N01.code, 'N01');
  assert.strictEqual(B.byCode.ATT2.expect, 0);
  assert.strictEqual(Object.keys(B.domains).length, 5);
});

// ---------- ۲) نرمال‌سازی ردیف‌های ایمپورت (مدارمانه، ردیف‌به‌ردیف) ----------
test('normalizeRows: ردیف معتبر کامل، با test_id و نام فست خودکار', () => {
  const { items, errors } = bank.normalizeRows([{ code: 'x1', domain: 'n', facet: 'N2', text: 'متن نمونه برای بررسی' }], 7);
  assert.strictEqual(errors.length, 0);
  assert.strictEqual(items.length, 1);
  assert.strictEqual(items[0].code, 'X1');
  assert.strictEqual(items[0].test_id, 7);
  assert.strictEqual(items[0].domain, 'N');
  assert.ok(items[0].facet_name && /[\u0600-\u06FF]/.test(items[0].facet_name), 'نام فست فارسی پر نشده: ' + items[0].facet_name);
});

test('normalizeRows: دامنه از فست استنتاج می‌شود و فست نامعتبر رد می‌شود', () => {
  const ok = bank.normalizeRows([{ code: 'A1', facet: 'O3', text: 'متن' }], 1);
  assert.strictEqual(ok.items[0].domain, 'O');
  assert.strictEqual(ok.errors.length, 0);
  const bad = bank.normalizeRows([{ code: 'A2', facet: 'Z9', text: 'متن' }], 1);
  assert.strictEqual(bad.items.length, 0);
  assert.ok(/دامنه|فست/.test(bad.errors[0].reason), bad.errors[0].reason);
});

test('normalizeRows: کد یا متن خراب فقط همان ردیف را باطل می‌کند (نه کل فایل)', () => {
  const rows = [
    { code: 'K1', domain: 'N', facet: 'N1', text: 'متن سالم' },
    { code: '', domain: 'N', facet: 'N1', text: 'بی‌کد' },
    { code: 'K2', domain: 'N', facet: 'N1', text: '' },
    { code: 'K1', domain: 'E', facet: 'E1', text: 'کد تکراری' },
    { code: 'K3', domain: 'C', facet: 'N1', text: 'دامنه با فست نمی‌خواند' },
    { code: 'K4', domain: 'A', facet: 'A2', text: 'متن سالم دوم', kind: 'attention' },
    { code: 'K5', domain: 'A', facet: 'A3', text: 'نوع نامعتبر', kind: 'nonsense' },
  ];
  const { items, errors } = bank.normalizeRows(rows, 3);
  assert.strictEqual(items.length, 2, 'کدهای پذیرفته: ' + items.map((x) => x.code).join(','));
  assert.strictEqual(errors.length, 5, 'خطاها: ' + JSON.stringify(errors));
  assert.ok(errors.every((e) => e.row >= 2 && e.reason), 'هر خطا باید ردیف و دلیل داشته باشد');
  assert.ok(errors.some((e) => /تکراری/.test(e.reason)));
  assert.ok(errors.some((e) => /نوع/.test(e.reason) || /هم‌خوان/.test(e.reason)));
});

test('normalizeRows: پارامترها در بازه امن می‌مانند و مقادیر پیش‌فرض پر می‌شوند', () => {
  const { items } = bank.normalizeRows([{ code: 'P1', domain: 'E', facet: 'E1', text: 'متن', a: 99, b: -99, reverse: '1' }], 1);
  assert.strictEqual(items[0].a, 4);
  assert.strictEqual(items[0].b, -4);
  assert.strictEqual(items[0].reverse, 1);
  assert.strictEqual(items[0].status, 'active');
  assert.strictEqual(items[0].kind, 'normal');
  assert.strictEqual(items[0].source, 'licensed');
});
