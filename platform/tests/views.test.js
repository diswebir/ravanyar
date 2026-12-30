/**
 * تست دود قالب‌ها: هر صفحه با داده ساختگی رندر می‌شود تا خطای متغیر تعریف‌نشده
 * (ReferenceError) و نام فیلد اشتباه در زمان اجرا گرفته شود.
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');
const ejs = require('ejs');

const VIEWS = path.join(__dirname, '..', 'src', 'views');
const fmtDate = (v) => (v ? String(v) : '—');
const base = { siteName: 'تست', fmtDate, path: '/', title: 'تست', user: null, installed: true };
const staff = { id: 2, name: 'کاربر تست', role: 'center_admin', center_id: 1, email: 'x@y.z' };
const admin = { id: 1, name: 'ابرمدیر', role: 'super_admin', center_id: null, email: 'a@b.c' };

const usage = { used: 3, quota: 30, left: 27 };
const pkg = { package_name: 'بسته پایه', quota: 30, expires_at: null, test_id_list: [1] };
const chartRow = { code: 'N', name: 'روان‌رنجوری', description: 'توضیح', relative: 42, raw: 1.7, level: 'mid', label: 'متوسط', sd: 0.9, answered: 50, confidence: 91 };

const cases = [
  ['auth/login', { error: null, notice: null, next: '/', email: '' }],
  ['install/step1', { error: null, notice: null, values: {} }],
  ['error', { title: 'خطا', message: 'پیام' }],
  ['exam/closed', { title: 'بسته', message: 'پیام' }],
  ['exam/register', { token: 't', testTitle: 'NEO', patientName: '', error: null, values: {} }],
  ['exam/take', { token: 't', testTitle: 'NEO', antiCheat: { flagLimit: 5 } }],
  ['admin/dashboard', { stats: { centers: 1, packages: 3, patients: 0, sessions: 0, reports: 0 }, recent: [] }],
  ['admin/centers', { centers: [], error: null, ok: null, values: {} }],
  ['admin/packages', { packages: [], tests: [], error: null, ok: null, values: {} }],
  ['admin/assign', { centers: [], packages: [], assignments: [], error: null, ok: null }],
  ['admin/users', { users: [], centers: [], error: null, ok: null, values: {}, created: false }],
  ['center/dashboard', { stats: { patients: 0, active: 0, reports: 0 }, pkg, usage, recent: [] }],
  ['center/patients', { patients: [], pkg, usage, error: null, editing: null, values: {}, ok: null }],
  ['center/new-exam', { patients: [], tests: [], pkg, error: null, values: {} }],
  ['center/exams', { sessions: [], createdId: null }],
  ['analytics/list', { reports: [], centers: [], selectedCenter: null, isSuper: false }],
  ['analytics/report', {
    report: {
      session_id: 1, test_title: 'NEO', center_name: 'م', reg_name: 'الف', reg_age: 30, reg_gender: 'male',
      completed_at: null, created_at: '2026-01-01', total_items: 255, overall_score: 50, overall_confidence: 80, flag_count: 0,
    },
    chart: [chartRow],
    warnings: [{ code: 'attention', text: 'هشدار نمونه' }],
    validity: { status: 'questionable', label: 'نیازمند بررسی' },
    methodNote: 'توضیح',
  }],
  ['analytics/dashboard', { totals: { total: 0, withWarnings: 0, avgScore: null, avgConf: null }, byFactor: [], recentFlags: [] }],
];

for (const [view, locals] of cases) {
  test(`قالب ${view} بدون خطا رندر می‌شود`, async () => {
    const user = view.startsWith('admin/') || view === 'analytics/list' || view === 'analytics/dashboard' ? admin : staff;
    const needsUser = !['auth/login', 'install/step1', 'error', 'exam/closed', 'exam/register', 'exam/take'].includes(view);
    const data = Object.assign({}, base, { user: needsUser ? (view.startsWith('analytics/') && view !== 'analytics/list' ? staff : user) : null }, locals);
    if (view === 'analytics/list') data.isSuper = true;
    const file = path.join(VIEWS, `${view}.ejs`);
    const html = ejs.render(fs.readFileSync(file, 'utf8'), data, { filename: file, root: VIEWS });
    assert.match(html, /<html lang="fa" dir="rtl">/);
    assert.ok(html.length > 500);
  });
}
