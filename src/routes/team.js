'use strict';

const express = require('express');
const state = require('../state');
const { requireRole, requireUser, csrfToken, setFlash } = require('../auth');
const { sendPage } = require('../render');
const { field, button, pageHeader, dataTable, badge, postForm, esc } = require('../views');
const { asyncRoute, runAction, idParam } = require('../http');
const { createCenterUser, listCenterUsers, setUserActive, resetUserPassword, CENTER_ROLES } = require('../services/users');
const { requiredText, validEmail, validPassword, ROLE_LABELS } = require('../../lib/validation');
const { formatDateTime } = require('../../lib/format');

const router = express.Router();
const adminOnly = requireRole('admin');

function roleOptions() {
  return CENTER_ROLES.map(r => ({ value: r, label: ROLE_LABELS[r] }));
}

router.get('/team', requireUser, adminOnly, asyncRoute(async (req, res) => {
  const users = await listCenterUsers(state.pool, req.user.tenant_id);
  const rows = users.map(u => {
    const self = u.id === req.user.id;
    const toggle = self ? '<span class="muted">حساب شما</span>' : postForm(`/team/${u.id}/active`, `<input type="hidden" name="active" value="${u.active ? '0' : '1'}">
        <button class="table-link" type="submit">${u.active ? 'غیرفعال‌سازی' : 'فعال‌سازی'}</button>`, {
      csrf: csrfToken(req),
      confirmText: u.active ? 'دسترسی این کاربر قطع می‌شود. ادامه می‌دهید؟' : 'دسترسی این کاربر دوباره فعال می‌شود.',
    });
    const reset = self ? '' : `<details class="reset"><summary>تغییر رمز</summary>${postForm(`/team/${u.id}/password`, `
        ${field({ name: 'password', label: 'رمز جدید', type: 'password', required: true, autocomplete: 'new-password', hint: 'حداقل ۱۲ نویسه' })}
        <button class="btn btn-secondary btn-sm" type="submit">ثبت رمز جدید</button>`, { csrf: csrfToken(req), className: 'stack' })}</details>`;
    return `<td>${esc(u.name)}</td><td dir="ltr">${esc(u.email)}</td><td>${esc(ROLE_LABELS[u.role] || u.role)}</td>
      <td>${u.active ? badge('فعال', 'green') : badge('غیرفعال', 'gray')}</td>
      <td>${u.last_login_at ? formatDateTime(u.last_login_at) : '—'}</td>
      <td class="actions-cell">${toggle}${reset}</td>`;
  });
  const body = `${pageHeader({ eyebrow: 'مدیریت مرکز', title: 'کاربران مرکز', subtitle: 'منشی‌ها و روان‌شناسان مرکز را اینجا اضافه کنید. هر کاربر فقط به داده‌های همین مرکز دسترسی دارد.' })}
    <div class="two-col">
      <section class="panel">${dataTable(['نام', 'ایمیل', 'نقش', 'وضعیت', 'آخرین ورود', 'عملیات'], rows, 'کاربری ثبت نشده است.')}</section>
      <section class="panel">
        <h2>افزودن کاربر</h2>
        <p class="hint">منشی به پرونده‌ها و دعوت‌ها دسترسی دارد. روان‌شناس و مدیر علاوه بر آن به گزارش‌ها هم دسترسی دارند.</p>
        ${postForm('/team', `
          ${field({ name: 'name', label: 'نام و نام خانوادگی', required: true, maxlength: 160 })}
          ${field({ name: 'email', label: 'ایمیل', type: 'email', required: true, dir: 'ltr' })}
          ${field({ name: 'role', label: 'نقش', type: 'select', options: roleOptions(), value: 'secretary', required: true })}
          ${field({ name: 'password', label: 'رمز اولیه', type: 'password', required: true, autocomplete: 'new-password', hint: 'حداقل ۱۲ نویسه. کاربر می‌تواند آن را تغییر دهد.' })}
          <div class="form-actions">${button('ایجاد کاربر')}</div>`, { csrf: csrfToken(req), className: 'stack' })}
      </section>
    </div>`;
  return sendPage(req, res, { title: 'کاربران مرکز', body });
}));

router.post('/team', requireUser, adminOnly, asyncRoute(async (req, res) => {
  const name = requiredText(req.body.name, { label: 'نام' });
  const email = validEmail(req.body.email);
  const pass = validPassword(req.body.password, 'رمز اولیه');
  const role = CENTER_ROLES.includes(req.body.role) ? req.body.role : null;
  for (const r of [name, email, pass]) {
    if (r.error) {
      setFlash(req, 'error', r.error);
      return res.redirect('/team');
    }
  }
  if (!role) {
    setFlash(req, 'error', 'نقش کاربری معتبر نیست.');
    return res.redirect('/team');
  }
  return runAction(req, res, () => createCenterUser(state.pool, {
    tenantId: req.user.tenant_id,
    name: name.value,
    email: email.value,
    password: pass.value,
    role,
    actorId: req.user.id,
  }), { success: 'کاربر جدید ایجاد شد.', failRedirect: '/team', successRedirect: '/team' });
}));

router.post('/team/:id/active', requireUser, adminOnly, asyncRoute(async (req, res) => {
  const id = idParam(req.params.id);
  if (!id) return res.redirect('/team');
  const active = req.body.active === '1';
  return runAction(req, res, () => setUserActive(state.pool, {
    tenantId: req.user.tenant_id,
    userId: id,
    active,
    actorId: req.user.id,
  }), { success: active ? 'کاربر فعال شد.' : 'کاربر غیرفعال شد.', failRedirect: '/team', successRedirect: '/team' });
}));

router.post('/team/:id/password', requireUser, adminOnly, asyncRoute(async (req, res) => {
  const id = idParam(req.params.id);
  const pass = validPassword(req.body.password);
  if (!id) return res.redirect('/team');
  if (pass.error) {
    setFlash(req, 'error', pass.error);
    return res.redirect('/team');
  }
  return runAction(req, res, () => resetUserPassword(state.pool, {
    tenantId: req.user.tenant_id,
    userId: id,
    password: pass.value,
    actorId: req.user.id,
  }), { success: 'رمز کاربر تغییر کرد.', failRedirect: '/team', successRedirect: '/team' });
}));

module.exports = router;
