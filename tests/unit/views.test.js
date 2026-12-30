'use strict';
// هر قالب باید با داده‌ی نمونه بدون خطا رندر شود (گرفتن خطاهای ReferenceError در قالب‌ها)
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const ejs = require('ejs');
const { baseLocals } = require('../helpers');
const { computeResult } = require('../../src/engine');
const { BANK, FACETS, DOMAINS, LIKERT } = require('../../src/items');

const VIEWS = path.join(__dirname, '..', '..', 'views');
const render = (view, locals) => ejs.renderFile(path.join(VIEWS, `${view}.ejs`), baseLocals(locals), { views: [VIEWS] });

const owner = { id: 2, role: 'owner', name: 'مالک', center: { name: 'مرکز الف' } };
const admin = { id: 1, role: 'superadmin', name: 'مدیر' };
const dt = new Date('2026-12-13T08:00:00Z');
const assessment = { id: 9, full_name: 'نمونه', status: 'completed', eff_status: 'completed', created_at: dt, started_at: dt, completed_at: dt, expires_at: dt, token: 'x'.repeat(48), phone: null, birth_year: 1990, gender: 'male', validity: 'valid' };
const resp = BANK.slice(0, 60).map((b, i) => ({ item_code: b.code, value: (i % 5) + 1, rt_ms: 3000 }));
const result = computeResult(resp, 's');

const cases = [
  ['login', { title: 'ورود', error: 'خطا', email: 'a@b.co' }],
  ['install', { title: 'نصب', error: null, checks: [{ label: 'نسخه', ok: true, value: 'v22' }], values: { dbHost: 'localhost', dbPort: '3306', siteName: 's', timezone: 'Asia/Tehran', baseUrl: '', adminName: '', adminEmail: '', dbName: '', dbUser: '' } }],
  ['install-done', { title: 'ok', ok: true }],
  ['error', { title: 'خطا', message: 'پیام' }],
  ['account', { title: 'حساب', user: owner }],
  ['admin', { title: 'داشبورد', user: admin, centers: [{ id: 1, name: 'الف', phone: '0912', status: 'active', package_id: 1, package_name: 'بسته', max_assessments: 10, used_assessments: 3, package_expires_at: dt, completed_count: 2, open_count: 1 }], packages: [{ id: 1, name: 'بسته', max_assessments: 10, duration_days: 365, price: 0 }], totals: { completed: 2, open_count: 1, patients: 3 } }],
  ['admin-packages', { title: 'بسته‌ها', user: admin, packages: [{ id: 1, name: 'بسته', max_assessments: 10, duration_days: 365, price: 500000, centers_count: 1 }] }],
  ['center', { title: 'داشبورد', user: owner, center: { name: 'الف', package_id: 1, package_expires_at: dt }, pkg: { name: 'بسته', max_assessments: 10 }, status: { ok: true, remaining: 7 }, patients: [{ id: 1, full_name: 'ب', phone: null, last_id: 9, last_status: 'completed', completed_at: dt, created_at: dt }], q: '', stats: { completed: 1, open: 0 }, pager: { page: 1, pages: 3, total: 60 } }],
  ['center-patient', { title: 'ب', user: owner, p: { id: 1, full_name: 'ب', phone: '0912', birth_year: 1990, gender: 'female', created_at: dt }, assessments: [assessment], status: { ok: true, remaining: 2 } }],
  ['center-settings', { title: 'تنظیمات', user: owner, center: { name: 'الف', phone: null, address: null, used_assessments: 2, package_expires_at: dt }, pkg: { name: 'بسته', max_assessments: 10 }, status: { ok: true, remaining: 8 } }],
  ['audit', { title: 'گزارش', user: owner, scope: 'center', rows: [{ id: 1, action: 'patient.create', target: 'patient:4', created_at: dt, actor_name: 'مالک' }] }],
  ['audit', { title: 'گزارش', user: admin, scope: 'admin', pager: { page: 1, pages: 1, total: 1 }, rows: [{ id: 2, action: 'auth.login', target: null, ip: '1.2.3.4', created_at: dt, actor_name: 'مدیر', center_name: null }] }],
  ['center-staff', { title: 'منشی‌ها', user: owner, staff: [{ id: 5, name: 'م', email: 'm@x.co', status: 'active', last_login_at: null }] }],
  ['assessment', { title: 'آزمون', user: owner, a: { ...assessment, status: 'pending', eff_status: 'pending' }, link: 'https://x/t/abc', qr: 'data:image/png;base64,AAAA', result: null, answered: 0, domains: DOMAINS }],
  ['report', { title: 'گزارش', user: owner, a: assessment, result }],
  ['patient-message', { title: 'پیام', heading: 'ثبت شد', text: 'متن', ok: true }],
  ['patient-register', { title: 'ثبت‌نام', token: 'x'.repeat(48), error: 'خطای نمونه', name: '', year: '', gender: '' }],
  ['patient-question', { title: 'آزمون', testMode: true, token: 'x'.repeat(48), q: { code: 'N1-01', text: 'سؤال نمونه', facet: 'N1' }, likert: LIKERT, progress: { answered: 4, percent: 2 }, error: null }],
];

for (const [view, locals] of cases) {
  test(`قالب ${view} رندر می‌شود`, async () => {
    const html = await render(view, locals);
    assert.ok(html.includes('<html'), 'ساختار HTML');
    assert.ok(!/\bundefined\b/.test(html), 'نباید undefined دیده شود');
  });
}

test('فرم‌های POST همه توکن CSRF دارند', async () => {
  const centers = [{ id: 1, name: 'الف', phone: null, status: 'active', package_id: 1, package_name: 'بسته', max_assessments: 10, used_assessments: 3, package_expires_at: dt, completed_count: 2, open_count: 1 }];
  const html = await render('admin', { title: 'd', shell: true, user: admin, centers, packages: [{ id: 1, name: 'بسته', max_assessments: 10, duration_days: 365, price: 0 }], totals: { completed: 0, open_count: 0, patients: 0 } });
  const forms = html.match(/<form[^>]*method="post"[\s\S]*?<\/form>/g) || [];
  assert.ok(forms.length >= 4, `forms=${forms.length}`);
  for (const f of forms) assert.match(f, /name="_csrf"/);
});

test('تعداد مؤلفه‌ها در قالب گزارش با بانک یکی است', () => {
  assert.equal(FACETS.length, 30);
});
