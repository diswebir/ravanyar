'use strict';
/**
 * tests/settings.test.js — قرارداد تنظیمات مرکز (server/lib/settings.js).
 *
 * منطق: تنظیمات باید (۱) با مقدار قبلی ادغام شود، (۲) مقدار نامعتبر را رد یا محدود کند،
 * (۳) هرگز NaN یا کلید ناشناخته به دیتابیس نرود، و (۴) فقط کلیدهای مصرف‌شده را نگه دارد.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const Cfg = require('../server/lib/settings');

const BASE = { strict_anti_cheat: true, require_fullscreen: true, show_report_to_client: false, min_item_ms: 900, exam_minutes: 45, default_form: 'adaptive', note: '' };

test('sanitize: ورودی خالی = پیش‌فرض ایمن (ناظر سخت‌گیرانه و تمام‌صفحه روشن)', () => {
  const s = Cfg.sanitize({}, {});
  assert.equal(s.strict_anti_cheat, true);
  assert.equal(s.require_fullscreen, true);
  assert.equal(s.show_report_to_client, false);
  assert.equal(s.min_item_ms, 900);
  assert.equal(s.exam_minutes, 45);
  assert.equal(s.default_form, 'adaptive');
});

test('sanitize: به‌روزرسانی جزئی، بقیه کلیدها را حفظ می‌کند (رفع باگ ریست)', () => {
  const prev = { ...BASE, strict_anti_cheat: false, exam_minutes: 70, default_form: 'adaptive-fast', min_item_ms: 1200 };
  const s = Cfg.sanitize({ show_report_to_client: true }, prev);
  assert.equal(s.show_report_to_client, true, 'کلید ارسالی اعمال نشد');
  assert.equal(s.strict_anti_cheat, false, 'ناظر سخت‌گیرانه بی‌صدا روشن شد');
  assert.equal(s.exam_minutes, 70, 'مدت آزمون ریست شد');
  assert.equal(s.min_item_ms, 1200, 'حداقل زمان پاسخ ریست شد');
  assert.equal(s.default_form, 'adaptive-fast', 'فرم پیش‌فرض ریست شد');
});

test('sanitize: ورودی غیرآبجکت و مقادیر تهی، داده قبلی را خراب نمی‌کند', () => {
  for (const junk of [null, undefined, 'string', 42, [], NaN]) {
    const s = Cfg.sanitize(junk, { ...BASE, exam_minutes: 90 });
    assert.equal(s.exam_minutes, 90, 'برای ورودی ' + JSON.stringify(junk));
  }
  const s2 = Cfg.sanitize({ exam_minutes: null, min_item_ms: undefined }, { ...BASE, exam_minutes: 60, min_item_ms: 1500 });
  assert.equal(s2.exam_minutes, 60);
  assert.equal(s2.min_item_ms, 1500);
});

test('sanitize: رشته‌های عددی پذیرفته و اعداد خارج از بازه محدود می‌شوند (نه NaN)', () => {
  const s = Cfg.sanitize({ exam_minutes: '60', min_item_ms: '1200' }, {});
  assert.equal(s.exam_minutes, 60);
  assert.equal(s.min_item_ms, 1200);
  const c = Cfg.sanitize({ exam_minutes: 9999, min_item_ms: 1 }, {});
  assert.equal(c.exam_minutes, 180);
  assert.equal(c.min_item_ms, 250);
  const f = Cfg.sanitize({ exam_minutes: 1, min_item_ms: 999999 }, {});
  assert.equal(f.exam_minutes, 10);
  assert.equal(f.min_item_ms, 5000);
  const fallback = Cfg.sanitize({ exam_minutes: null, min_item_ms: '' }, { ...BASE, exam_minutes: 55, min_item_ms: 800 });
  assert.equal(fallback.exam_minutes, 55, 'null نباید مقدار قبلی را خراب کند');
  assert.equal(fallback.min_item_ms, 800);
  let nan = null;
  try { Cfg.sanitize({ exam_minutes: NaN }, {}); } catch (e) { nan = e; }
  assert.equal(nan && nan.http, 422, 'NaN ارسالی باید رد شود');
});

test('sanitize: مقدار غیرعددی یا بولِ نامعقول → خطای ۴۲۲ با کد E_VALIDATION', () => {
  for (const bad of ['خیلی', 'abc', {}, [], 'true1']) {
    let err = null;
    try { Cfg.sanitize({ min_item_ms: bad }, {}); } catch (e) { err = e; }
    assert.ok(err, 'نباید پذیرفته می‌شد: ' + JSON.stringify(bad));
    assert.equal(err.http, 422);
    assert.equal(err.code, 'E_VALIDATION');
  }
  let err = null;
  try { Cfg.sanitize({ exam_minutes: '۴۵ دقیقه' }, {}); } catch (e) { err = e; }
  assert.equal(err && err.http, 422, 'رشته غیرعدد باید رد شود نه اینکه بی‌صدا تبدیل شود');
});

test('sanitize: فرم ناشناخته فقط با validateForm خطا می‌دهد، وگرنه به مقدار معتبر قبلی برمی‌گردد', () => {
  let err = null;
  try { Cfg.sanitize({ default_form: 'bogus' }, {}, { validateForm: true }); } catch (e) { err = e; }
  assert.equal(err && err.http, 422);
  assert.match(err.message, /شناخته‌شده نیست/);

  const tolerant = Cfg.sanitize({ default_form: 'bogus' }, { ...BASE, default_form: 'classic-70' });
  assert.equal(tolerant.default_form, 'classic-70');
  assert.equal(Cfg.sanitize({ default_form: 'adaptive-precise' }, {}, { validateForm: true }).default_form, 'adaptive-precise');
  assert.equal(Cfg.sanitize({ default_form: '' }, {}, { validateForm: true }).default_form, 'adaptive');
});

test('sanitize: کلیدهای ناشناخته (سهمیه، بسته، id) راهشان به تنظیمات نیست', () => {
  const s = Cfg.sanitize({ credits: 9999, max_clients: 50, package_id: 3, id: 99, exam_minutes: 50 }, {});
  assert.deepEqual(Object.keys(s).sort(), ['default_form', 'exam_minutes', 'min_item_ms', 'note', 'require_fullscreen', 'show_report_to_client', 'strict_anti_cheat']);
  assert.equal(s.exam_minutes, 50);
});

test('sanitize: یادداشت کوتاه می‌شود و ارقام فارسی در بازه پذیرفته می‌شود', () => {
  let long = null;
  try { Cfg.sanitize({ note: 'الف'.repeat(200) }, {}); } catch (e) { long = e; }
  assert.equal(long && long.http, 422, 'یادداشت خیلی بلند باید رد شود، نه اینکه بی‌صدا بریده شود');
  assert.equal(Cfg.sanitize({ note: 'ن'.repeat(120) }, {}).note.length, 120);
  assert.equal(Cfg.sanitize({ note: '' }, { ...BASE, note: 'پاک شود' }).note, '', 'رشته خالی = پاک‌کردن یادداشت');
  assert.equal(Cfg.sanitize({ exam_minutes: '۷۰' }, {}).exam_minutes, 70);
  assert.equal(Cfg.sanitize({ note: null }, { ...BASE, note: 'یادداشت قبلی' }).note, 'یادداشت قبلی');
});

test('pickCenterKeys: فقط کلیدهای مجاز، بدون مقدار تهی', () => {
  assert.deepEqual(Cfg.pickCenterKeys({ allow_retake: true, junk: 1, exam_minutes: 60, note: '', min_item_ms: null }), { exam_minutes: 60, note: '' });
  assert.deepEqual(Cfg.pickCenterKeys(null), {});
  assert.deepEqual(Cfg.pickCenterKeys('nope'), {});
});

test('formCodes: چهار فرم شناخته‌شده از داده‌های سامانه خوانده می‌شود', () => {
  const f = Cfg.formCodes();
  assert.ok(Array.isArray(f) && f.length >= 4, f.join(','));
  for (const code of ['adaptive', 'adaptive-fast', 'classic-70']) assert.ok(f.includes(code), 'نباید: ' + code);
  assert.deepEqual(f.slice().sort(), require('../server/data').defs().forms.map((x) => x.code).slice().sort());
});
