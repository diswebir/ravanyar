'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { can, PERMISSIONS } = require('../../src/permissions');

test('ماتریس نقش‌ها: منشی دعوت و فهرست را دارد ولی گزارش و حذف ندارد', () => {
  const secretary = { role: 'secretary' };
  assert.equal(can(secretary, 'invite'), true);
  assert.equal(can(secretary, 'viewClients'), true);
  assert.equal(can(secretary, 'viewReports'), false);
  assert.equal(can(secretary, 'deleteClient'), false);
  assert.equal(can(secretary, 'manageStaff'), false);
});

test('متخصص گزارش را می‌بیند اما دعوت یا مدیریت کاربران را ندارد', () => {
  const specialist = { role: 'specialist' };
  assert.equal(can(specialist, 'viewReports'), true);
  assert.equal(can(specialist, 'invite'), false);
  assert.equal(can(specialist, 'manageStaff'), false);
});

test('مدیر مرکز همه‌ی امکانات مرکز را دارد؛ مدیر سامانه داده‌ی مراجع ندارد', () => {
  const manager = { role: 'manager' };
  for (const perm of Object.keys(PERMISSIONS)) assert.equal(can(manager, perm), true, perm);
  const admin = { role: 'admin' };
  for (const perm of Object.keys(PERMISSIONS)) assert.equal(can(admin, perm), false, `admin/${perm}`);
});

test('کاربر نامعتبر یا مجوز ناشناخته هیچ دسترسی ندارد', () => {
  assert.equal(can(null, 'invite'), false);
  assert.equal(can({ role: 'manager' }, 'unknownPermission'), false);
  assert.equal(can({ role: '__proto__' }, 'invite'), false);
});
