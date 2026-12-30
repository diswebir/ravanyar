'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const installer = require('../../src/services/installer');
const accounts = require('../../src/services/accounts');
const { DomainError } = accounts;

const GOOD = {
  host: 'localhost', port: '3306', user: 'db_user', password: 'x', database: 'ravan_db',
  adminName: 'مدیر', adminEmail: 'Admin@Example.com', adminPassword: 'a-long-password', publicUrl: 'https://example.com/',
};

test('validateInput: ورودی درست، ایمیل به حروف کوچک و آدرس بدون اسلش انتهایی', () => {
  const v = installer.validateInput(GOOD);
  assert.equal(v.adminEmail, 'admin@example.com');
  assert.equal(v.publicUrl, 'https://example.com');
  assert.equal(v.cfg.port, 3306);
});

test('validateInput: نام پایگاه‌داده فقط حروف لاتین، عدد و _', () => {
  assert.throws(() => installer.validateInput({ ...GOOD, database: 'ravan-db; DROP' }), DomainError);
  assert.throws(() => installer.validateInput({ ...GOOD, database: 'a'.repeat(65) }), DomainError);
});

test('validateInput: رمز ضعیف و آدرس عمومی نامعتبر رد می‌شوند', () => {
  assert.throws(() => installer.validateInput({ ...GOOD, adminPassword: 'short' }), DomainError);
  assert.throws(() => installer.validateInput({ ...GOOD, publicUrl: 'ftp://x.com' }), DomainError);
});

test('validateInput: نام کاربر پایگاه‌داده الزامی است', () => {
  assert.throws(() => installer.validateInput({ ...GOOD, user: '' }), /کاربر/);
});

test('normalizePackageInput: سقف، آزمون‌های نامعتبر و تکراری', () => {
  const p = accounts.normalizePackageInput({ name: 'بسته', maxParticipants: '۵۰', assessments: ['neo-long', 'neo-long', 'bogus'] });
  assert.equal(p.max, 50);
  assert.equal(p.assessments, 'neo-long');
  assert.throws(() => accounts.normalizePackageInput({ name: 'x', maxParticipants: 0, assessments: ['neo-long'] }), DomainError);
  assert.throws(() => accounts.normalizePackageInput({ name: 'x', maxParticipants: 5, assessments: ['bogus'] }), DomainError);
});

test('پیش‌فرض‌های بسته‌ها: سه بسته با سقف صعودی و آزمون مجاز', () => {
  const pk = installer.DEFAULT_PACKAGES;
  assert.equal(pk.length, 3);
  assert.deepEqual(pk.map((p) => p.max), [...pk.map((p) => p.max)].sort((a, b) => a - b));
  for (const p of pk) assert.equal(p.assessments, 'neo-long');
});
