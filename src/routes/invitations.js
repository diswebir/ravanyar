'use strict';

const express = require('express');
const QRCode = require('qrcode');
const state = require('../state');
const { requireRole, csrfToken, setFlash } = require('../auth');
const { sendPage, sendError } = require('../render');
const { field, button, pageHeader, dataTable, badge, postForm, linkButton, esc, progressBar, emptyState, icon } = require('../views');
const { asyncRoute, runAction, idParam } = require('../http');
const { createInvitation, listInvitations, getInvitation, revokeInvitation } = require('../services/invitations');
const { listClients } = require('../services/clients');
const { getActivePlan } = require('../services/centers');
const { ITEM_COUNT, TEST_LABEL, TEST_CODE } = require('../../lib/ipip');
const oneTimeLinks = require('../one-time-links');
const { formatDate, formatDateTime, formatNumber, statusLabel, statusTone } = require('../../lib/format');

const router = express.Router();
const staff = requireRole('admin', 'psychologist', 'secretary');
const STATUS_FILTERS = ['pending', 'started', 'completed', 'revoked', 'expired'];

function publicBase(req) {
  if (state.config && state.config.publicUrl) return state.config.publicUrl;
  return `${req.protocol}://${req.get('host')}`;
}

router.get('/invitations', staff, asyncRoute(async (req, res) => {
  const status = STATUS_FILTERS.includes(req.query.status) ? req.query.status : '';
  const rows = await listInvitations(state.pool, req.user.tenant_id, { status });
  const filter = ['', ...STATUS_FILTERS].map(s => `<a class="chip${status === s ? ' active' : ''}" href="/invitations${s ? `?status=${s}` : ''}">${s ? esc(statusLabel(s)) : 'همه'}</a>`).join('');
  const body = `${pageHeader({
    eyebrow: 'آزمون‌ها',
    title: 'دعوت‌های آزمون',
    subtitle: 'هر دعوت یک پیوند شخصی و یک‌بارمصرف برای شروع آزمون است.',
    actions: linkButton('/invitations/new', `${icon('plus')}<span>دعوت جدید</span>`, 'primary'),
  })}
    <section class="panel">
      <div class="chips" role="navigation" aria-label="فیلتر وضعیت">${filter}</div>
      ${dataTable(['مراجع', 'آزمون', 'وضعیت', 'پیشرفت', 'ایجاد', 'انقضا', ''],
        rows.map(r => `<td><a href="/clients/${r.client_id}">${esc(r.full_name)}</a></td>
          <td>${esc(TEST_LABEL)}</td>
          <td>${badge(statusLabel(r.status), statusTone(r.status))}</td>
          <td class="usage-cell"><span>${formatNumber(r.answered)} / ${ITEM_COUNT}</span></td>
          <td>${formatDate(r.created_at)}</td>
          <td>${formatDate(r.expires_at)}</td>
          <td><a class="table-link" href="/invitations/${r.id}">جزئیات</a></td>`),
        'دعوتی با این فیلتر وجود ندارد.')}
    </section>`;
  return sendPage(req, res, { title: 'دعوت‌های آزمون', body });
}));

router.get('/invitations/new', staff, asyncRoute(async (req, res) => {
  const plan = await getActivePlan(state.pool, req.user.tenant_id);
  const clients = (await listClients(state.pool, req.user.tenant_id)).filter(c => c.consent_at);
  const preselect = idParam(req.query.client);
  const reserveInfo = plan
    ? `${formatNumber(plan.remaining)} واحد باقی‌مانده از بستهٔ «${esc(plan.name)}»`
    : 'بستهٔ فعالی وجود ندارد';
  const body = `${pageHeader({ eyebrow: 'دعوت جدید', title: 'ارسال آزمون', subtitle: 'پس از ساخت دعوت، یک QR و پیوند یک‌بارنمایش داده می‌شود.', actions: linkButton('/invitations', 'بازگشت') })}
    <section class="panel panel-narrow">
      ${clients.length ? postForm('/invitations', `
        ${field({ name: 'client_id', label: 'مراجع', type: 'select', required: true, value: preselect || '', options: [{ value: '', label: 'انتخاب کنید' }, ...clients.map(c => ({ value: c.id, label: c.full_name }))] })}
        <div class="info-box"><b>آزمون:</b> ${esc(TEST_LABEL)} · ${ITEM_COUNT} عبارت<br><b>سهمیه:</b> ${reserveInfo}<br><span class="hint">این آزمون برای بزرگسالان (۱۸ سال و بالاتر) است. ترجمهٔ فارسی هنوز اعتبارسنجی نشده و نتیجه فقط نمرهٔ خام توصیفی است.</span></div>
        <div class="form-actions">${button('ساخت دعوت و QR', { extra: plan && plan.remaining > 0 ? '' : 'disabled' })}</div>`, { csrf: csrfToken(req), className: 'stack' })
        : emptyState('مراجعی با رضایت ثبت‌شده وجود ندارد. ابتدا پروندهٔ مراجع را بسازید و رضایت او را ثبت کنید.')}
    </section>`;
  return sendPage(req, res, { title: 'دعوت جدید', body });
}));

router.post('/invitations', staff, asyncRoute(async (req, res) => {
  const clientId = idParam(req.body.client_id);
  if (!clientId || req.body.test_code && req.body.test_code !== TEST_CODE) {
    setFlash(req, 'error', 'مراجع یا آزمون انتخاب‌شده معتبر نیست.');
    return res.redirect('/invitations/new');
  }
  let created = null;
  return runAction(req, res, async () => {
    created = await createInvitation(state.pool, { tenantId: req.user.tenant_id, clientId, actorId: req.user.id });
    oneTimeLinks.remember(req.sessionID, created.id, `${publicBase(req)}/take/${created.token}`);
    return created;
  }, { success: 'دعوت ساخته شد. QR را برای مراجع نمایش دهید.', failRedirect: '/invitations/new', successRedirect: c => `/invitations/${c.id}/link` });
}));

router.get('/invitations/:id/link', staff, asyncRoute(async (req, res) => {
  const id = idParam(req.params.id);
  const inv = id && await getInvitation(state.pool, req.user.tenant_id, id);
  if (!inv) return sendError(req, res, 404, 'یافت نشد', 'دعوت موردنظر پیدا نشد.');
  const url = id ? oneTimeLinks.take(req.sessionID, id) : null;
  if (!url) {
    setFlash(req, 'info', 'پیوند دعوت فقط یک بار بلافاصله پس از ساخت نمایش داده می‌شود. برای دعوت جدید، دعوت تازه بسازید.');
    return res.redirect(`/invitations/${id}`);
  }
  const qr = await QRCode.toDataURL(url, { errorCorrectionLevel: 'M', margin: 2, width: 320, type: 'image/png' });
  const body = `${pageHeader({ eyebrow: 'دعوت ساخته شد', title: `دعوت ${inv.full_name}`, subtitle: 'این پیوند را با مراجع به اشتراک بگذارید. پس از بستن این صفحه دوباره نمایش داده نمی‌شود.' })}
    <div class="two-col">
      <section class="panel qr-panel">
        <img class="qr" src="${qr}" width="320" height="320" alt="QR کد پیوند آزمون">
        <p class="hint">مراجع QR را اسکن کرده و پیش از شروع، رضایت و سن خود را تأیید می‌کند.</p>
      </section>
      <section class="panel">
        <h2>پیوند آزمون</h2>
        <p class="link-box" dir="ltr" id="invite-link">${esc(url)}</p>
        <div class="form-actions"><button class="btn btn-secondary" type="button" data-copy="#invite-link">کپی پیوند</button></div>
        <dl class="kv"><dt>مهلت</dt><dd>${formatDateTime(inv.expires_at)}</dd><dt>وضعیت</dt><dd>${badge(statusLabel(inv.status), statusTone(inv.status))}</dd></dl>
        <p class="hint">اگر پیوند لو رفت یا گم شد، همین دعوت را لغو کنید و دعوت جدید بسازید.</p>
        <div class="form-actions">${linkButton(`/invitations/${id}`, 'رفتن به جزئیات دعوت', 'primary')}</div>
      </section>
    </div>`;
  return sendPage(req, res, { title: 'پیوند دعوت', body });
}));

router.get('/invitations/:id', staff, asyncRoute(async (req, res) => {
  const id = idParam(req.params.id);
  const inv = id && await getInvitation(state.pool, req.user.tenant_id, id);
  if (!inv) return sendError(req, res, 404, 'یافت نشد', 'دعوت موردنظر پیدا نشد.');
  const open = ['pending', 'started'].includes(inv.status);
  const pct = (inv.answered / ITEM_COUNT) * 100;
  const body = `${pageHeader({
    eyebrow: 'جزئیات دعوت',
    title: inv.full_name,
    subtitle: `${TEST_LABEL}`,
    actions: [
      `<a class="btn btn-secondary" href="/clients/${inv.client_id}">پروندهٔ مراجع</a>`,
      inv.status === 'completed' ? linkButton(`/reports/${id}`, 'مشاهدهٔ گزارش', 'primary') : '',
    ].join(''),
  })}
    <div class="two-col">
      <section class="panel">
        <h2>وضعیت</h2>
        <p>${badge(statusLabel(inv.status), statusTone(inv.status))}</p>
        ${progressBar(pct, 'پیشرفت پاسخ‌ها')}
        <p class="muted">${formatNumber(inv.answered)} از ${ITEM_COUNT} پاسخ ثبت شده است.</p>
        <dl class="kv">
          <dt>ایجاد</dt><dd>${formatDateTime(inv.created_at)}</dd>
          <dt>شروع</dt><dd>${inv.started_at ? formatDateTime(inv.started_at) : '—'}</dd>
          <dt>تکمیل</dt><dd>${inv.completed_at ? formatDateTime(inv.completed_at) : '—'}</dd>
          <dt>مهلت</dt><dd>${formatDateTime(inv.expires_at)}</dd>
        </dl>
      </section>
      <section class="panel">
        <h2>اقدامات</h2>
        ${open ? `<p class="hint">لغو دعوت، پیوند فعلی را بی‌اثر می‌کند و سهمیهٔ رزروشده را آزاد می‌کند.</p>${postForm(`/invitations/${id}/revoke`, `<div class="form-actions"><button class="btn btn-danger" type="submit">لغو دعوت</button></div>`, { csrf: csrfToken(req), confirmText: 'این دعوت لغو شود؟ پیوند فعلی دیگر کار نمی‌کند.' })}` : '<p class="muted">برای این دعوت اقدام دیگری لازم نیست.</p>'}
      </section>
    </div>`;
  return sendPage(req, res, { title: 'جزئیات دعوت', body });
}));

router.post('/invitations/:id/revoke', staff, asyncRoute(async (req, res) => {
  const id = idParam(req.params.id);
  if (!id) return res.redirect('/invitations');
  return runAction(req, res, () => revokeInvitation(state.pool, {
    tenantId: req.user.tenant_id,
    invitationId: id,
    actorId: req.user.id,
  }), { success: 'دعوت لغو شد.', failRedirect: `/invitations/${id}`, successRedirect: `/invitations/${id}` });
}));

module.exports = router;
