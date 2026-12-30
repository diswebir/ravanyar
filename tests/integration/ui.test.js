'use strict';

/**
 * رابط کاربری و صفحات خطا — یکپارچه (HTTP)
 *  - منوی مدیر شامل «گزارش رخدادها» و آیکون‌های SVG است
 *  - صفحه خطا داخل قالب اصلی رندر می‌شود (نه پاسخ ساده بازگشتی)
 *  - ورود با نام کاربری ناموجود و رمز نادرست، پیام یکسان دارد
 */

const test = require('node:test');
const assert = require('node:assert');
const request = require('supertest');
const { createTestServer } = require('../helpers/server-harness');

const csrfOf = (html) => (html.match(/name="_csrf" value="([^"]+)"/) || [])[1] || '';

test('رابط کاربری: منو، صفحات خطا و پیام ورود', async (t) => {
  const { app } = await createTestServer(); // harness مدیر admin/Admin12345 را می‌سازد
  const admin = request.agent(app);
  const lp = await admin.get('/login');
  await admin.post('/login').type('form').send({ username: 'admin', password: 'Admin12345', _csrf: csrfOf(lp.text) });

  await t.test('منوی مدیر: آیکون SVG و لینک گزارش رخدادها', async () => {
    const page = await admin.get('/admin');
    assert.strictEqual(page.status, 200);
    const nav = page.text.match(/<nav aria-label="پیمایش اصلی">([\s\S]*?)<\/nav>/);
    assert.ok(nav, 'منوی اصلی باید وجود داشته باشد');
    assert.match(nav[1], /href="\/admin\/audit"/, 'گزارش رخدادها باید در منو باشد');
    assert.ok((nav[1].match(/<svg/g) || []).length >= 7, 'هر آیتم منو آیکون SVG دارد');
    assert.ok(!/undefined/.test(page.text), 'هیچ «undefined» در HTML نباشد');
  });

  await t.test('گزارش رخدادها (ممیزی) باز می‌شود', async () => {
    const r = await admin.get('/admin/audit');
    assert.strictEqual(r.status, 200);
  });

  await t.test('صفحه ۴۰۴ برای کاربر وارد‌شده داخل قالب اصلی است', async () => {
    const r = await admin.get('/admin/centers/999999');
    assert.strictEqual(r.status, 404);
    assert.match(r.text, /class="card error-card"/, 'قالب صفحه خطا باید رندر شود');
    assert.match(r.text, /href="\/admin\/centers"|class="sidebar"/, 'منوی اصلی باید نمایش داده شود');
    assert.match(r.text, /data-back/, 'دکمه بازگشت بدون javascript: باشد');
    assert.doesNotMatch(r.text, /<body style="font-family:Tahoma/, 'نباید به پاسخ ساده برگردد');
  });

  await t.test('ورود: نام کاربری ناموجود و رمز اشتباه، پیام یکسان دارند', async () => {
    const a = request.agent(app);
    const l1 = await a.get('/login');
    const wrongPass = await a.post('/login').type('form').send({ username: 'admin', password: 'WrongPass1', _csrf: csrfOf(l1.text) });
    const l2 = await a.get('/login');
    const noUser = await a.post('/login').type('form').send({ username: 'nobody-here', password: 'WrongPass1', _csrf: csrfOf(l2.text) });
    const msg = /نام کاربری یا رمز عبور نادرست است/;
    assert.match(wrongPass.text, msg);
    assert.match(noUser.text, msg);
    assert.strictEqual(wrongPass.status, noUser.status);
  });
});
