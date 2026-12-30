'use strict';

const express = require('express');
const state = require('../state');
const { requireRole, csrfToken, setFlash } = require('../auth');
const { sendPage, sendError } = require('../render');
const { field, button, pageHeader, dataTable, badge, postForm, linkButton, esc, emptyState, statCard, icon } = require('../views');
const { asyncRoute, runAction, idParam } = require('../http');
const { createClient, listClients, getClient, listClientInvitations, recordConsent } = require('../services/clients');
const { requiredText, optionalMobile, optionalBirthYear } = require('../../lib/validation');
const { formatDate, formatDateTime, formatNumber, statusLabel, statusTone } = require('../../lib/format');
const { TEST_LABEL } = require('../../lib/ipip');

const router = express.Router();
const staff = requireRole('admin', 'psychologist', 'secretary');

const CONSENT_TEXT = 'مراجع با آگاهی از هدف آزمون، نحوهٔ استفاده از نتایج و محرمانگی اطلاعات، رضایت خود را اعلام کرده است.';

router.get('/clients', staff, asyncRoute(async (req, res) => {
  const q = String(req.query.q || '').trim().slice(0, 100);
  const rows = await listClients(state.pool, req.user.tenant_id, q);
  const body = `${pageHeader({
    eyebrow: 'پرونده‌ها',
    title: 'مراجعان',
    subtitle: 'پروندهٔ هر مراجع باید پیش از دعوت به آزمون، رضایت ثبت‌شده داشته باشد.',
    actions: linkButton('/clients/new', `${icon('plus')}<span>مراجع جدید</span>`, 'primary'),
  })}
    <section class="panel">
      <form class="search-bar" method="get" action="/clients" role="search">
        <input type="search" name="q" value="${esc(q)}" placeholder="جستجوی نام مراجع" maxlength="100" aria-label="جستجوی نام مراجع">
        <button class="btn btn-secondary" type="submit">جستجو</button>
      </form>
      ${dataTable(['نام', 'تماس', 'سال تولد', 'رضایت', 'آزمون‌های تکمیل‌شده', ''],
        rows.map(r => `<td>${esc(r.full_name)}</td><td dir="ltr">${esc(r.mobile || '—')}</td><td>${r.birth_year || '—'}</td>
          <td>${r.consent_at ? badge('ثبت شده', 'green') : badge('ثبت نشده', 'amber')}</td><td>${formatNumber(r.completed_count)}</td>
          <td><a class="table-link" href="/clients/${r.id}">پرونده ←</a></td>`),
        q ? 'مراجعی با این نام پیدا نشد.' : 'هنوز مراجعی ثبت نشده است.')}
    </section>`;
  return sendPage(req, res, { title: 'مراجعان', body });
}));

router.get('/clients/new', staff, (req, res) => {
  const body = `${pageHeader({ eyebrow: 'پروندهٔ جدید', title: 'ثبت مراجع', subtitle: 'فقط اطلاعات لازم را ثبت کنید. پیش از ثبت، رضایت مراجع را بگیرید.', actions: linkButton('/clients', 'بازگشت') })}
    <section class="panel panel-narrow">
      ${postForm('/clients', `
        ${field({ name: 'full_name', label: 'نام و نام خانوادگی', required: true, maxlength: 160 })}
        ${field({ name: 'mobile', label: 'شمارهٔ تماس', type: 'tel', dir: 'ltr', maxlength: 40, hint: 'اختیاری' })}
        ${field({ name: 'birth_year', label: 'سال تولد (میلادی)', type: 'number', min: 1900, max: 2100, dir: 'ltr', hint: 'اختیاری؛ برای کنترل سن ۱۸+ استفاده می‌شود.' })}
        <div class="consent-box">
          <h2>رضایت مراجع</h2>
          <p>${esc(CONSENT_TEXT)}</p>
          ${field({ name: 'consent', label: 'رضایت مراجع را دریافت و ثبت کرده‌ام.', type: 'checkbox', required: true })}
        </div>
        <div class="form-actions">${button('ثبت پرونده')}</div>`, { csrf: csrfToken(req), className: 'stack' })}
    </section>`;
  return sendPage(req, res, { title: 'مراجع جدید', body });
});

router.post('/clients', staff, asyncRoute(async (req, res) => {
  const b = req.body || {};
  const name = requiredText(b.full_name, { label: 'نام مراجع' });
  const mobile = optionalMobile(b.mobile);
  const birth = optionalBirthYear(b.birth_year);
  for (const r of [name, mobile, birth]) {
    if (r.error) {
      setFlash(req, 'error', r.error);
      return res.redirect('/clients/new');
    }
  }
  let newId = null;
  return runAction(req, res, async () => {
    newId = await createClient(state.pool, {
      tenantId: req.user.tenant_id,
      actorId: req.user.id,
      fullName: name.value,
      mobile: mobile.value,
      birthYear: birth.value,
      consentConfirmed: b.consent === '1',
    });
    return newId;
  }, { success: 'پرونده ثبت شد.', failRedirect: '/clients/new', successRedirect: () => `/clients/${newId}` });
}));

router.get('/clients/:id', staff, asyncRoute(async (req, res) => {
  const id = idParam(req.params.id);
  const client = id && await getClient(state.pool, req.user.tenant_id, id);
  if (!client) return sendError(req, res, 404, 'یافت نشد', 'پروندهٔ موردنظر پیدا نشد یا به آن دسترسی ندارید.');
  const invitations = await listClientInvitations(state.pool, req.user.tenant_id, id);
  const consentBlock = client.consent_at
    ? `<div class="alert alert-success"><span>رضایت در ${formatDateTime(client.consent_at)} ثبت شده است.</span></div>`
    : `<div class="consent-box"><h2>ثبت رضایت</h2><p>${esc(CONSENT_TEXT)}</p>${postForm(`/clients/${id}/consent`, `${field({ name: 'consent', label: 'رضایت مراجع را دریافت و ثبت کرده‌ام.', type: 'checkbox', required: true })}<div class="form-actions">${button('ثبت رضایت')}</div>`, { csrf: csrfToken(req), className: 'stack' })}</div>`;
  const body = `${pageHeader({
    eyebrow: 'پروندهٔ مراجع',
    title: client.full_name,
    subtitle: `ثبت‌شده در ${formatDate(client.created_at)}`,
    actions: client.consent_at ? linkButton(`/invitations/new?client=${id}`, `${icon('link')}<span>دعوت به آزمون</span>`, 'primary') : '',
  })}
    <div class="two-col">
      <section class="panel">
        <h2>اطلاعات</h2>
        <dl class="kv"><dt>تماس</dt><dd dir="ltr">${esc(client.mobile || '—')}</dd><dt>سال تولد</dt><dd>${client.birth_year || '—'}</dd></dl>
      </section>
      <section class="panel">${consentBlock}</section>
    </div>
    <section class="panel">
      <div class="panel-head"><h2>دعوت‌های آزمون</h2></div>
      ${dataTable(['آزمون', 'وضعیت', 'ایجاد', 'تکمیل', ''],
        invitations.map(i => `<td>${esc(TEST_LABEL)}</td><td>${badge(statusLabel(i.status), statusTone(i.status))}</td><td>${formatDate(i.created_at)}</td><td>${i.completed_at ? formatDate(i.completed_at) : '—'}</td><td><a class="table-link" href="/invitations/${i.id}">جزئیات</a></td>`),
        'هنوز دعوتی برای این مراجع ثبت نشده است.')}
    </section>`;
  return sendPage(req, res, { title: client.full_name, body });
}));

router.post('/clients/:id/consent', staff, asyncRoute(async (req, res) => {
  const id = idParam(req.params.id);
  if (!id) return res.redirect('/clients');
  const back = `/clients/${id}`;
  if (req.body.consent !== '1') {
    setFlash(req, 'error', 'برای ثبت رضایت، تأیید آن را علامت بزنید.');
    return res.redirect(back);
  }
  return runAction(req, res, () => recordConsent(state.pool, {
    tenantId: req.user.tenant_id,
    clientId: id,
    actorId: req.user.id,
  }), { success: 'رضایت ثبت شد.', failRedirect: back, successRedirect: back });
}));

module.exports = router;
