'use strict';

const express = require('express');
const state = require('../state');
const { requireRole, csrfToken, setFlash } = require('../auth');
const { sendPage, sendError } = require('../render');
const { field, button, pageHeader, dataTable, badge, postForm, linkButton, esc, progressBar, emptyState } = require('../views');
const { asyncRoute, runAction, idParam } = require('../http');
const { listCenters, getCenter, createCenter, assignPlan, getActivePlan, DEFAULT_PLAN_NAME, DEFAULT_PLAN_LIMIT } = require('../services/centers');
const { listCenterUsers } = require('../services/users');
const { DomainError } = require('../services/errors');
const { cleanText, requiredText, validEmail, validPassword, positiveInt, optionalDate } = require('../../lib/validation');
const { formatNumber, formatDate, formatDateTime } = require('../../lib/format');

const router = express.Router();
const superOnly = requireRole('superadmin');

router.get('/centers', superOnly, asyncRoute(async (req, res) => {
  const centers = await listCenters(state.pool);
  const rows = centers.map(c => {
    const pct = c.completed_test_limit ? (c.completed_tests / c.completed_test_limit) * 100 : 0;
    return `<td><a href="/centers/${c.id}">${esc(c.name)}</a></td>
      <td>${esc(c.plan_name || 'بدون بسته')}</td>
      <td class="usage-cell"><span>${formatNumber(c.completed_tests)} / ${formatNumber(c.completed_test_limit)}</span>${progressBar(pct, 'مصرف بسته')}</td>
      <td>${formatNumber(c.user_count)}</td>
      <td>${formatNumber(c.client_count)}</td>
      <td>${c.active ? badge('فعال', 'green') : badge('غیرفعال', 'gray')}</td>
      <td><a class="table-link" href="/centers/${c.id}">مدیریت</a></td>`;
  });
  const body = `${pageHeader({
    eyebrow: 'مدیریت سامانه',
    title: 'مراکز و بسته‌ها',
    subtitle: 'هر مرکز فضای کاری، کاربران و سهمیهٔ آزمون مستقل دارد. این بخش به پرونده‌های مراجعان دسترسی ندارد.',
    actions: linkButton('/centers/new', 'افزودن مرکز', 'primary'),
  })}
    <section class="panel">${dataTable(['مرکز', 'بسته', 'مصرف آزمون', 'کاربران', 'مراجعان', 'وضعیت', ''], rows, 'هنوز مرکزی ثبت نشده است.')}</section>`;
  return sendPage(req, res, { title: 'مراکز', body });
}));

router.get('/centers/new', superOnly, (req, res) => {
  const body = `${pageHeader({ eyebrow: 'مرکز جدید', title: 'افزودن مرکز', subtitle: 'مرکز با یک مدیر اختصاصی و یک بستهٔ آزمون ساخته می‌شود.', actions: linkButton('/centers', 'بازگشت') })}
    <section class="panel panel-narrow">
      ${postForm('/centers', `
        <h2 class="form-section">مشخصات مرکز</h2>
        ${field({ name: 'name', label: 'نام مرکز', required: true, maxlength: 160 })}
        <h2 class="form-section">مدیر مرکز</h2>
        ${field({ name: 'admin_name', label: 'نام مدیر', required: true, maxlength: 160 })}
        ${field({ name: 'admin_email', label: 'ایمیل مدیر', type: 'email', required: true, dir: 'ltr' })}
        ${field({ name: 'admin_password', label: 'رمز اولیه', type: 'password', required: true, autocomplete: 'new-password', hint: 'حداقل ۱۲ نویسه. مدیر می‌تواند بعداً تغییر دهد.' })}
        <h2 class="form-section">بسته</h2>
        ${field({ name: 'plan_name', label: 'نام بسته', value: DEFAULT_PLAN_NAME, maxlength: 120 })}
        ${field({ name: 'plan_limit', label: 'سقف آزمون‌های تکمیل‌شده', type: 'number', value: DEFAULT_PLAN_LIMIT, min: 1, max: 100000, required: true })}
        <div class="form-actions">${button('ایجاد مرکز')}</div>`, { csrf: csrfToken(req), className: 'stack' })}
    </section>`;
  return sendPage(req, res, { title: 'افزودن مرکز', body });
});

router.post('/centers', superOnly, asyncRoute(async (req, res) => {
  const b = req.body || {};
  const name = requiredText(b.name, { label: 'نام مرکز' });
  const adminName = requiredText(b.admin_name, { label: 'نام مدیر' });
  const adminEmail = validEmail(b.admin_email);
  const adminPass = validPassword(b.admin_password, 'رمز اولیه');
  const planName = requiredText(b.plan_name || DEFAULT_PLAN_NAME, { label: 'نام بسته', max: 120 });
  const limit = positiveInt(b.plan_limit, { label: 'سقف آزمون', min: 1, max: 100000 });
  for (const r of [name, adminName, adminEmail, adminPass, planName, limit]) {
    if (r.error) {
      setFlash(req, 'error', r.error);
      return res.redirect('/centers/new');
    }
  }
  return runAction(req, res, () => createCenter(state.pool, {
    name: name.value,
    adminName: adminName.value,
    adminEmail: adminEmail.value,
    adminPassword: adminPass.value,
    planName: planName.value,
    planLimit: limit.value,
    actorId: req.user.id,
  }), {
    success: 'مرکز و مدیر آن ایجاد شد.',
    failRedirect: '/centers/new',
    successRedirect: '/centers',
  });
}));

router.get('/centers/:id', superOnly, asyncRoute(async (req, res) => {
  const id = idParam(req.params.id);
  const center = id && await getCenter(state.pool, id);
  if (!center) return sendError(req, res, 404, 'یافت نشد', 'مرکز موردنظر پیدا نشد.');
  const [plans] = await state.pool.execute(
    `SELECT id, name, completed_test_limit, completed_tests, DATE_FORMAT(expires_on, '%Y-%m-%d') AS expires_on, active, created_at
     FROM plans WHERE tenant_id = ? ORDER BY id DESC LIMIT 20`,
    [id]
  );
  const users = await listCenterUsers(state.pool, id);
  const current = await getActivePlan(state.pool, id);
  const planRows = plans.map(p => `<td>${esc(p.name)}</td>
    <td>${formatNumber(p.completed_tests)} / ${formatNumber(p.completed_test_limit)}</td>
    <td>${p.expires_on ? formatDate(p.expires_on + 'T00:00:00Z') : 'بدون انقضا'}</td>
    <td>${p.active ? badge('فعال', 'green') : badge('آرشیو', 'gray')}</td>
    <td>${formatDate(p.created_at)}</td>`);
  const userRows = users.map(u => `<td>${esc(u.name)}</td><td dir="ltr">${esc(u.email)}</td><td>${esc(u.role === 'admin' ? 'مدیر' : u.role)}</td><td>${u.active ? badge('فعال', 'green') : badge('غیرفعال', 'gray')}</td><td>${u.last_login_at ? formatDateTime(u.last_login_at) : '—'}</td>`);
  const body = `${pageHeader({ eyebrow: 'مرکز', title: center.name, subtitle: `ایجادشده در ${formatDate(center.created_at)}`, actions: linkButton('/centers', 'بازگشت به مراکز') })}
    <div class="two-col">
      <section class="panel">
        <div class="panel-head"><h2>بستهٔ جاری</h2></div>
        ${current ? `<p><b>${esc(current.name)}</b></p>${progressBar(current.completed_test_limit ? current.completed_tests / current.completed_test_limit * 100 : 0, 'مصرف')}<p class="muted">${formatNumber(current.completed_tests)} از ${formatNumber(current.completed_test_limit)} آزمون تکمیل‌شده · باقی‌مانده ${formatNumber(current.remaining)}</p>` : emptyState('بستهٔ فعالی وجود ندارد.')}
      </section>
      <section class="panel">
        <h2>ثبت بستهٔ جدید</h2>
        <p class="hint">بستهٔ جدید، بستهٔ قبلی را آرشیو می‌کند و شمارندهٔ مصرف از صفر شروع می‌شود. سابقهٔ بسته‌های قبلی حفظ می‌شود.</p>
        ${postForm(`/centers/${id}/plan`, `
          ${field({ name: 'plan_name', label: 'نام بسته', value: current ? current.name : DEFAULT_PLAN_NAME, required: true, maxlength: 120 })}
          ${field({ name: 'plan_limit', label: 'سقف آزمون‌های تکمیل‌شده', type: 'number', value: current ? current.completed_test_limit : DEFAULT_PLAN_LIMIT, min: 1, max: 100000, required: true })}
          ${field({ name: 'expires_on', label: 'تاریخ انقضا', type: 'date', hint: 'اختیاری. خالی یعنی بدون انقضا.', dir: 'ltr' })}
          <div class="form-actions">${button('ثبت بستهٔ جدید')}</div>`, { csrf: csrfToken(req), confirmText: 'بستهٔ جدید جایگزین بستهٔ فعلی می‌شود. ادامه می‌دهید؟', className: 'stack' })}
      </section>
    </div>
    <section class="panel"><h2>سابقهٔ بسته‌ها</h2>${dataTable(['بسته', 'مصرف', 'انقضا', 'وضعیت', 'تاریخ ثبت'], planRows, 'بسته‌ای ثبت نشده است.')}</section>
    <section class="panel"><h2>کاربران مرکز</h2>${dataTable(['نام', 'ایمیل', 'نقش', 'وضعیت', 'آخرین ورود'], userRows, 'کاربری ثبت نشده است.')}</section>`;
  return sendPage(req, res, { title: center.name, body });
}));

router.post('/centers/:id/plan', superOnly, asyncRoute(async (req, res) => {
  const id = idParam(req.params.id);
  const back = `/centers/${req.params.id}`;
  if (!id) return sendError(req, res, 404, 'یافت نشد', 'مرکز موردنظر پیدا نشد.');
  const name = requiredText(req.body.plan_name, { label: 'نام بسته', max: 120 });
  const limit = positiveInt(req.body.plan_limit, { label: 'سقف آزمون', min: 1, max: 100000 });
  const expires = optionalDate(req.body.expires_on);
  for (const r of [name, limit, expires]) {
    if (r.error) {
      setFlash(req, 'error', r.error);
      return res.redirect(back);
    }
  }
  return runAction(req, res, () => assignPlan(state.pool, {
    tenantId: id,
    name: name.value,
    limit: limit.value,
    expiresOn: expires.value,
    actorId: req.user.id,
  }), { success: 'بستهٔ جدید ثبت شد.', failRedirect: back, successRedirect: back });
}));

module.exports = router;
