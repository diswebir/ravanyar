'use strict';
/**
 * همه‌ی قالب‌ها با داده‌ی نمونه رندر می‌شوند تا خطای زمان اجرا (مثلاً خاصیت تهی) زودتر دیده شود.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const pub = require('../../src/views/public');
const admin = require('../../src/views/admin');
const center = require('../../src/views/center');
const { layout, ROLE_LABEL } = require('../../src/views/layout');
const { reportPage } = require('../../src/views/report');
const { scoreAttempt } = require('../../src/assessment/score');
const engine = require('../../src/assessment/engine');

const NOW = new Date('2026-12-13T10:00:00Z');
const SEED = 'abcdefabcdefabcdefabcdefabcdefab';
const CSRF = 'csrf-token-sample';

function sampleResult() {
  const answers = [];
  for (let g = 0; g < 400; g += 1) {
    const step = engine.nextStep({ seed: SEED, answers });
    if (!step) break;
    if (step.kind === 'attention') answers.push({ itemId: step.itemId, value: engine.ATTENTION_BY_ID.get(step.itemId).expected, latencyMs: 2000 });
    else answers.push({ itemId: step.itemId, value: (g % 5) + 1, latencyMs: 3000 });
  }
  return scoreAttempt({ seed: SEED, answers, integrityEvents: 2 });
}

const pkg = { id: 1, name: 'بسته‌ی پایه', max_participants: 60, assessments: 'neo-long', assessmentList: ['neo-long'], is_active: 1, centers_count: 2 };
const centerRow = { id: 3, name: 'مرکز نمونه', status: 'active', package_name: 'بسته‌ی پایه', participants: 5, max_participants: 60, open_invites: 2, created_at: NOW };

test('صفحات عمومی: ورود، نصب، دعوت نامعتبر، ثبت‌نام، دستورالعمل، آزمون، پایان', () => {
  const invite = { center_name: 'مرکز نمونه' };
  const pages = [
    pub.loginPage({ csrf: CSRF, errorText: 'خطا' }),
    pub.installGate(NOW.toISOString()),
    pub.installWizard({ csrf: CSRF, defaults: { host: 'localhost' }, errorText: 'x' }),
    pub.installDone(),
    pub.invalidInvite(),
    pub.registerPage({ csrf: CSRF, invite, errorText: 'x', values: { fullName: 'ali' } }),
    pub.instructionsPage({ csrf: CSRF }),
    pub.testPage({ csrf: CSRF, item: { id: 5, text: 'نمونه' }, index: 3, answeredCount: 2, isAttention: false }),
    pub.testPage({ csrf: CSRF, item: { id: 9001, text: 'نمونه' }, index: 31, answeredCount: 30, isAttention: true }),
    pub.finishPage(),
    pub.expiredPage('x'),
    pub.notFoundPage(),
    pub.landingPage(),
    pub.stepper(2),
  ];
  for (const html of pages) {
    assert.equal(typeof html, 'string');
    assert.ok(html.length > 20);
  }
});

test('صفحات مرکز: داشبورد، دعوت‌ها، QR، مراجعین، پرونده، کاربران، حساب، فعالیت', () => {
  const invites = [{ id: 1, assessment_code: 'neo-long', created_at: NOW, expires_at: NOW, used_at: null, revoked_at: null, status: 'active', statusLabel: 'فعال', participant_name: null }];
  const recent = [{ id: 9, status: 'completed', assessment_code: 'neo-long', started_at: NOW, finished_at: NOW, participant_id: 4, full_name: 'نمونه' }];
  const usage = { participants: 5, openInvites: 2 };
  const assessments = [{ code: 'neo-long', title: 'فرم بلند شخصیت (نئو-سبک)' }];
  const pages = [
    center.dashboardPage({ center: { ...centerRow, package_name: 'x' }, usage, limit: 60, recent, role: 'manager', canReport: true }),
    center.dashboardPage({ center: { ...centerRow, status: 'suspended' }, usage, limit: 60, recent: [], role: 'secretary', canReport: false }),
    center.invitesPage({ csrf: CSRF, invites, assessments, canCreate: true, justCreated: { id: 1 }, centerActive: true }),
    center.invitesPage({ csrf: CSRF, invites: [], assessments, canCreate: false, justCreated: null, centerActive: false }),
    center.qrPrintPage({ center: 'مرکز', testTitle: 'آزمون', qrDataUrl: 'data:image/png;base64,AAAA', url: 'https://x.test/join/t', expiresAt: NOW }),
    center.clientsPage({ rows: [{ id: 4, full_name: 'نمونه', age: 30, created_at: NOW, last_status: 'completed' }], q: 'نم', total: 30, page: 2, pages: 2, role: 'manager' }),
    center.clientsPage({ rows: [], q: '', total: 0, page: 1, pages: 1, role: 'secretary' }),
    center.clientDetailPage({ participant: { id: 4, full_name: 'نمونه', age: 30, phone: '0912', email: 'a@b.co', created_at: NOW, consent_at: NOW }, attempts: recent, canReport: true, canDelete: true, csrf: CSRF }),
    center.staffPage({ users: [{ id: 2, full_name: 'منشی', email: 's@x.co', role: 'secretary', is_active: 1, last_login_at: NOW }], csrf: CSRF, roles: ['manager', 'secretary', 'specialist'], ROLE: ROLE_LABEL }),
    center.accountPage({ csrf: CSRF, user: { full_name: 'مدیر', email: 'm@x.co' } }),
    center.centerActivityPage({ rows: [{ action: 'login', detail: '', created_at: NOW, actor: 'مدیر' }] }),
  ];
  for (const html of pages) assert.ok(html.length > 50);
});

test('صفحات مدیر سامانه: داشبورد، مرکز، بسته‌ها، فعالیت', () => {
  const pages = [
    admin.dashboardPage({
      centers: [centerRow], stats: { centers: 1, activeCenters: 1, participants: 5, completed: 2, openInvites: 2 },
      csrf: CSRF, packages: [pkg], auditRows: [{ action: 'login', detail: '', created_at: NOW }],
    }),
    admin.dashboardPage({ centers: [], stats: { centers: 0, activeCenters: 0, participants: 0, completed: 0, openInvites: 0 }, csrf: CSRF, packages: [], auditRows: [] }),
    admin.centerDetailPage({
      center: { ...centerRow, package_id: 1, max_participants: 60, assessments: 'neo-long', created_at: NOW },
      usage: { participants: 5, openInvites: 2 }, packages: [pkg], users: [{ id: 1, full_name: 'م', email: 'm@x.co', is_active: 1 }],
      auditRows: [], csrf: CSRF,
    }),
    admin.packagesPage({ packages: [pkg], csrf: CSRF }),
    admin.activityPage({ rows: [] }),
  ];
  for (const html of pages) assert.ok(html.length > 50);
});

test('گزارش کامل و لایه‌ی اصلی در همه‌ی حالت‌ها رندر می‌شوند', () => {
  const result = sampleResult();
  const html = reportPage({
    attempt: { id: 9, full_name: 'نمونه', age: 30, phone: '0912', started_at: NOW, finished_at: NOW, participant_id: 4 },
    result, centerName: 'مرکز', backHref: '/center/clients/4',
  });
  assert.match(html, /اعتبار پاسخ‌ها/);
  for (const mode of ['staff', 'public', 'participant', 'print']) {
    const page = layout({ title: 'عنوان', content: html, mode, user: { full_name: 'م', role: 'manager' }, nav: [], activePath: '/', csrf: CSRF, centerName: 'مرکز' });
    assert.match(page, /<html lang="fa" dir="rtl">/, mode);
  }
});
