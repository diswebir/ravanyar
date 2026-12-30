'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { esc, fmtNumber, fmtDate } = require('../../src/views/html');
const { layout } = require('../../src/views/layout');
const { reportPage } = require('../../src/views/report');
const { navFor, dashboardFor } = require('../../src/navigation');
const { scoreAttempt } = require('../../src/assessment/score');
const engine = require('../../src/assessment/engine');

test('esc: تمام کاراکترهای خطرناک HTML فرار داده می‌شوند', () => {
  assert.equal(esc('<img src=x onerror="alert(1)">&\'"'), '&lt;img src=x onerror=&quot;alert(1)&quot;&gt;&amp;&#39;&quot;');
  assert.equal(esc(null), '');
  assert.equal(esc(42), '42');
});

test('fmtNumber: ارقام فارسی و مقدار نامعتبر', () => {
  assert.match(fmtNumber(1234), /۱/);
  assert.equal(fmtNumber(null), '—');
  assert.equal(fmtNumber('abc'), '—');
});

test('fmtDate: تاریخ نامعتبر خط تیره می‌گیرد', () => {
  assert.equal(fmtDate('not-a-date'), '—');
  assert.equal(fmtDate(null), '—');
});

test('layout: زبان فارسی، RTL، بدون اسکریپت inline و با لینک‌های استاتیک', () => {
  const html = layout({ title: 'تست', content: '<p>سلام</p>', mode: 'public' });
  assert.match(html, /<html lang="fa" dir="rtl">/);
  assert.match(html, /<script src="\/static\/js\/app\.js" defer><\/script>/);
  assert.doesNotMatch(html, /<script>(?!<\/)/, 'اسکریپت inline مجاز نیست (CSP)');
  assert.doesNotMatch(html, / on[a-z]+="/i, 'handler inline مجاز نیست');
});

test('layout: عنوان و نام کاربر در HTML فرار داده می‌شوند', () => {
  const html = layout({
    title: '<b>x</b>', content: '', mode: 'staff',
    user: { full_name: '<script>bad()</script>', role: 'manager' }, nav: [], activePath: '/',
  });
  assert.doesNotMatch(html, /<script>bad/);
  assert.match(html, /&lt;script&gt;bad/);
});

test('منوی هر نقش فقط بخش‌های مجاز را دارد', () => {
  const sec = navFor({ role: 'secretary' }).map((i) => i.href);
  assert.ok(sec.includes('/center/invites'));
  assert.ok(!sec.includes('/center/staff'));
  const admin = navFor({ role: 'admin' }).map((i) => i.href);
  assert.ok(!admin.includes('/center/clients'));
  assert.equal(dashboardFor({ role: 'admin' }), '/admin');
  assert.equal(dashboardFor({ role: 'manager' }), '/center');
});

test('گزارش: محتوای کاربر هنگام نمایش فرار داده می‌شود و هشدار غیرتشخیصی وجود دارد', () => {
  const seed = '0a0b0c0d0e0f0a0b0c0d0e0f0a0b0c0d';
  const answers = [];
  for (let g = 0; g < 400; g += 1) {
    const step = engine.nextStep({ seed, answers });
    if (!step) break;
    if (step.kind === 'attention') answers.push({ itemId: step.itemId, value: engine.ATTENTION_BY_ID.get(step.itemId).expected, latencyMs: 2000 });
    else answers.push({ itemId: step.itemId, value: 3, latencyMs: 3000 });
  }
  const result = scoreAttempt({ seed, answers });
  const html = reportPage({
    attempt: { id: 1, full_name: '<img src=x onerror=alert(1)>', age: 20, started_at: new Date(), finished_at: new Date(), participant_id: 2 },
    result,
    centerName: 'مرکز <x>',
    backHref: '/center/clients/2',
  });
  assert.doesNotMatch(html, /<img src=x/);
  assert.match(html, /تشخیص روان‌شناختی یا درمانی نیست/);
  assert.match(html, /محدودیت‌ها/);
});
