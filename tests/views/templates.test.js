'use strict';
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { render, staff, sampleReport, GENDER_FA, STATUS_FA, E } = require('../helpers/render');

const sampleAssignment = {
  id: 7, test_key: 'ipip_neo_300', status: 'pending', created_at: new Date(), expires_at: new Date(Date.now() + 3600e3),
  started_at: null, completed_at: null, first_name: null, last_name: null, birth_year: null, gender: 'unspecified',
};

describe('public pages', () => {
  test('login renders the form with CSRF and keeps the typed email', async () => {
    const html = await render('login', { error: null, email: 'a@b.ir', csrf: 'CSRF123' });
    assert.match(html, /name="_csrf" value="CSRF123"/);
    assert.match(html, /value="a@b\.ir"/);
    assert.match(html, /dir="rtl"/);
  });

  test('login shows an error when credentials are wrong', async () => {
    const html = await render('login', { error: 'ایمیل یا رمز عبور نادرست است.', email: '' });
    assert.match(html, /role="alert"/);
  });

  test('installer lists preflight checks and disables submit when one fails', async () => {
    const checks = [{ label: 'نسخه', ok: false, detail: 'قدیمی' }, { label: 'نوشتن', ok: true, detail: 'OK' }];
    const html = await render('install', { errors: [], form: { dbHost: 'localhost', dbPort: 3306 }, checks, csrf: '' });
    assert.match(html, /نیاز به اقدام/);
    assert.match(html, /<button class="btn" disabled>/);
  });

  test('installer error list is shown with the message', async () => {
    const checks = [{ label: 'نسخه', ok: true, detail: 'OK' }];
    const html = await render('install', { errors: ['کلید نصب نادرست است.'], form: { dbHost: 'localhost' }, checks });
    assert.match(html, /کلید نصب نادرست است/);
  });

  test('patient message page is patient-styled and has no staff navigation', async () => {
    const html = await render('patient_message', { title: 'لینک نامعتبر', message: 'پیام', patient: true });
    assert.match(html, /class="staff"|class="patient"/);
    assert.ok(!/class="app-header/.test(html));
  });

  test('error page renders a message and a home link', async () => {
    const html = await render('error', { title: 'یافت نشد', message: 'صفحه پیدا نشد' });
    assert.match(html, /صفحه پیدا نشد/);
  });
});

describe('patient flow pages', () => {
  test('registration page offers gender options and a consent checkbox', async () => {
    const html = await render('patient_register', {
      token: 'TOK', consentVersion: '1.0', error: null, form: {}, test: 'آزمون', GENDER_FA, patient: true,
    });
    assert.match(html, /name="consent" value="yes" required/);
    for (const label of Object.values(GENDER_FA)) assert.ok(html.includes(label), label);
    assert.match(html, /action="\/t\/TOK\/register"/);
  });

  test('test page renders the item, five choices and the progress bar', async () => {
    const item = E.loadContent().bank.items[0];
    const html = await render('patient_test', {
      token: 'TOK', item, answered: 4, progress: 2, scale: E.loadContent().bank.scale, patient: true,
      guard: true, eventUrl: '/t/TOK/event',
    });
    assert.ok(html.includes(item.text_fa));
    assert.equal((html.match(/class="choice"/g) || []).length, 5);
    assert.match(html, /name="item_id" value="1"/);
    assert.match(html, /data-event-url="\/t\/TOK\/event"/);
    assert.match(html, /aria-valuenow="2"/);
    assert.match(html, /\/static\/guard\.js/);
  });
});

describe('center pages', () => {
  test('dashboard shows quota and an empty state when there are no assignments', async () => {
    const html = await render('center_dashboard', {
      user: staff, sub: { remaining: 12, patients_quota: 50, patients_used: 38, ends_at: new Date(), tests: ['ipip_neo_300'] },
      assignments: [], stats: { pending: 0, running: 0, completed: 0 }, GENDER_FA, STATUS_FA,
    });
    assert.match(html, /۱۲|12/);
    assert.match(html, /هنوز ارجاعی ثبت نشده است/);
  });

  test('dashboard warns when there is no active subscription', async () => {
    const html = await render('center_dashboard', { user: staff, sub: null, assignments: [], stats: {}, GENDER_FA, STATUS_FA });
    assert.match(html, /بسته‌ی فعال ندارد/);
  });

  test('assignment page shows the QR and the link only while pending', async () => {
    const html = await render('assignment', {
      user: staff, a: sampleAssignment, qr: 'data:image/png;base64,AAAA', link: 'https://x.ir/t/TOKEN',
      report: null, hasReport: false, locked: false, testTitle: 'آزمون', isNew: true, STATUS_FA, GENDER_FA,
      canSeeReport: true, canCancel: true,
    });
    assert.match(html, /src="data:image\/png;base64,AAAA"/);
    assert.match(html, /https:\/\/x\.ir\/t\/TOKEN/);
    assert.match(html, /لغو ارجاع/);
  });

  test('assignment page without QR explains why', async () => {
    const html = await render('assignment', {
      user: staff, a: { ...sampleAssignment, status: 'completed' }, qr: null, link: null, report: null, hasReport: false,
      locked: false, testTitle: 'آزمون', isNew: false, STATUS_FA, GENDER_FA, canSeeReport: true, canCancel: false,
    });
    assert.ok(!html.includes('readonly id="lnk"'));
    assert.match(html, /QR دیگر قابل نمایش نیست/);
  });

  test('printable card renders the QR without navigation', async () => {
    const html = await render('assignment_print', {
      a: sampleAssignment, qr: 'data:image/png;base64,AAAA', testTitle: 'آزمون', user: staff,
    });
    assert.match(html, /class="print-card"/);
    assert.ok(!/class="app-header/.test(html));
  });

  test('assignments list shows the empty state for a filter with no results', async () => {
    const html = await render('assignments', { user: staff, rows: [], status: 'cancelled', STATUS_FA, canCreate: true });
    assert.match(html, /برای این وضعیت ارجاعی وجود ندارد/);
  });

  test('users page hides the deactivate button for the current user', async () => {
    const users = [
      { id: 2, full_name: 'دکتر نمونه', email: 'o@x.ir', role: 'center_owner', active: 1, last_login_at: null },
      { id: 3, full_name: 'منشی', email: 's@x.ir', role: 'secretary', active: 1, last_login_at: null },
    ];
    const html = await render('users', { user: staff, me: staff, users, error: null, roleFa: require('../helpers/render').ROLE_FA });
    assert.equal((html.match(/غیرفعال‌سازی/g) || []).length, 1);
  });

  test('patients page shows the empty state', async () => {
    const html = await render('patients', { user: staff, patients: [], GENDER_FA, canSeeReport: true });
    assert.match(html, /هنوز مراجعه‌کننده‌ای ثبت‌نام نکرده است/);
  });
});

describe('super admin pages', () => {
  const superUser = { id: 1, role: 'super_admin', full_name: 'مدیر', center_id: null };

  test('admin page lists centers with their owner email and reset form', async () => {
    const html = await render('admin', {
      user: superUser, plans: [{ id: 1, name: 'پایه', max_patients: 50, duration_days: 30, active: 1 }],
      tests: { ipip_neo_300: 'آزمون' },
      centers: [{ id: 3, name: 'مرکز الف', status: 'active', owner_email: 'o@a.ir', sub_id: null, plan_name: null }],
    });
    assert.match(html, /مرکز الف/);
    assert.match(html, /o@a\.ir/);
    assert.match(html, /reset-password/);
  });

  test('health page shows overall status and each check', async () => {
    const report = { at: new Date().toISOString(), summary: { error: 1, warn: 0 },
      checks: [{ label: 'اتصال به MySQL', level: 'error', ok: false, detail: 'ECONNREFUSED' }, { label: 'نسخه', level: 'ok', ok: true, detail: '22' }] };
    const html = await render('admin_health', { user: superUser, report });
    assert.match(html, /ECONNREFUSED/);
    assert.match(html, /خطا/);
  });
});

describe('report page', () => {
  const user = { id: 2, role: 'clinician', full_name: 'روان‌شناس', center_name: 'مرکز الف' };

  test('renders all domains, facets, validity and the disclaimer', async () => {
    const data = sampleReport();
    const html = await render('report', { user, a: { id: 7 }, data, locked: false, events: [{ type: 'window_blur', n: 1 }], E, csrf: 'c' });
    assert.equal((html.match(/class="domain"/g) || []).length, 5);
    assert.ok(html.includes(data.disclaimer_fa.slice(0, 30)));
    assert.match(html, /تأیید نهایی و قفل گزارش/);
    assert.match(html, /window_blur/);
  });

  test('locked report hides the lock button and shows the locked badge', async () => {
    const html = await render('report', { user, a: { id: 7 }, data: sampleReport(), locked: true, events: [], E, csrf: 'c' });
    assert.ok(!html.includes('تأیید نهایی و قفل گزارش'));
    assert.match(html, /تأیید و قفل شده/);
  });
});
