'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const v = require('../../lib/validation');

test('Persian and Arabic digits are normalised and control characters removed', () => {
  assert.equal(v.toLatinDigits('۱۴۰۵ / ٠٩'), '1405 / 09');
  assert.equal(v.cleanText('  سلام\u200B   دنیا  ', 50), 'سلام دنیا');
  assert.equal(v.cleanText('abcdef', 3), 'abc');
});

test('required text enforces presence and length', () => {
  assert.equal(v.requiredText('   ', { label: 'نام' }).error, 'نام را وارد کنید.');
  assert.equal(v.requiredText('x'.repeat(5), { label: 'نام', max: 3 }).error, 'نام نباید بیشتر از 3 نویسه باشد.');
  assert.equal(v.requiredText(' علی ', { label: 'نام' }).value, 'علی');
});

test('mobile numbers are optional and must be plausible', () => {
  assert.deepEqual(v.optionalMobile(''), { value: null });
  assert.equal(v.optionalMobile('۰۹۱۲ ۳۴۵ ۶۷۸۹').value, '09123456789');
  assert.equal(v.optionalMobile('abc').error, 'شمارهٔ تماس معتبر نیست.');
});

test('emails are normalised and validated', () => {
  assert.equal(v.validEmail(' Admin@Example.COM ').value, 'admin@example.com');
  assert.ok(v.validEmail('not-an-email').error);
});

test('passwords need at least 12 characters', () => {
  assert.ok(v.validPassword('short-pass').error);
  assert.equal(v.validPassword('long-enough-pass').value, 'long-enough-pass');
});

test('birth year is optional, four digits, and within a sane range', () => {
  const now = new Date(Date.UTC(2026, 11, 13));
  assert.deepEqual(v.optionalBirthYear('', now), { value: null });
  assert.equal(v.optionalBirthYear('۱۹۸۵', now).value, 1985);
  assert.ok(v.optionalBirthYear('85', now).error);
  assert.ok(v.optionalBirthYear('1899', now).error);
  assert.ok(v.optionalBirthYear('2027', now).error);
});

test('adult check uses birth year and returns null when unknown', () => {
  const now = new Date(Date.UTC(2026, 11, 13));
  assert.equal(v.isAdultByBirthYear(null, now), null);
  assert.equal(v.isAdultByBirthYear(2008, now), true);
  assert.equal(v.isAdultByBirthYear(2009, now), false);
});

test('positive integers respect bounds', () => {
  assert.equal(v.positiveInt('30', { label: 'سقف', min: 1, max: 100 }).value, 30);
  assert.ok(v.positiveInt('0', { label: 'سقف', min: 1, max: 100 }).error);
  assert.ok(v.positiveInt('1.5', { label: 'سقف', min: 1, max: 100 }).error);
  assert.ok(v.positiveInt('101', { label: 'سقف', min: 1, max: 100 }).error);
});

test('optional dates reject impossible calendar days', () => {
  assert.deepEqual(v.optionalDate(''), { value: null });
  assert.equal(v.optionalDate('2027-02-28').value, '2027-02-28');
  assert.ok(v.optionalDate('2027-02-30').error);
  assert.ok(v.optionalDate('27-02-28').error);
});

test('public URLs must be https, or http only for localhost', () => {
  assert.equal(v.isAllowedPublicUrl('https://assessment.example.com'), true);
  assert.equal(v.isAllowedPublicUrl('http://localhost:3000'), true);
  assert.equal(v.isAllowedPublicUrl('http://assessment.example.com'), false);
  assert.equal(v.isAllowedPublicUrl('https://user:pass@example.com'), false);
  assert.equal(v.isAllowedPublicUrl('javascript:alert(1)'), false);
  assert.equal(v.isAllowedPublicUrl('not a url'), false);
});
