'use strict';

const express = require('express');
const state = require('../state');
const { requireRole } = require('../auth');
const { sendPage, sendError } = require('../render');
const { pageHeader, dataTable, linkButton, esc, emptyState, icon } = require('../views');
const { asyncRoute, idParam } = require('../http');
const { listCompletedReports, buildReport } = require('../services/reports');
const { DomainError } = require('../services/errors');
const { formatDateTime, formatScore } = require('../../lib/format');
const { DOMAIN_ORDER } = require('../../lib/ipip');
const { ITEM_COUNT } = require('../../lib/ipip');

const router = express.Router();
const clinicalStaff = requireRole('admin', 'psychologist');

const REPORT_NOTICE = 'این گزارش نمرهٔ خام توصیفی است. هنجار، صدک، طبقه‌بندی و تشخیص ندارد. ترجمهٔ فارسی این آزمون اعتبارسنجی نشده و تفسیر نهایی باید توسط روان‌شناس صورت گیرد.';

router.get('/reports', clinicalStaff, asyncRoute(async (req, res) => {
  const rows = await listCompletedReports(state.pool, req.user.tenant_id);
  const body = `${pageHeader({ eyebrow: 'نتایج', title: 'گزارش‌ها', subtitle: 'فقط آزمون‌های تکمیل‌شدهٔ مرکز شما.' })}
    <section class="panel">${dataTable(['مراجع', 'آزمون', 'تکمیل', ''],
      rows.map(r => `<td>${esc(r.full_name)}</td><td>IPIP-NEO-300</td><td>${formatDateTime(r.completed_at)}</td><td><a class="table-link" href="/reports/${r.id}">مشاهده ←</a></td>`),
      'هنوز آزمونی تکمیل نشده است.')}</section>`;
  return sendPage(req, res, { title: 'گزارش‌ها', body });
}));

router.get('/reports/:id', clinicalStaff, asyncRoute(async (req, res) => {
  const id = idParam(req.params.id);
  if (!id) return sendError(req, res, 404, 'یافت نشد', 'گزارش موردنظر پیدا نشد.');
  let report;
  try {
    report = await buildReport(state.pool, { tenantId: req.user.tenant_id, invitationId: id, viewerId: req.user.id });
  } catch (err) {
    if (err instanceof DomainError) return sendError(req, res, 404, 'گزارش در دسترس نیست', err.message);
    throw err;
  }
  const { scores } = report;
  const domainBlocks = DOMAIN_ORDER.map(code => {
    const d = scores.domains.find(x => x.code === code);
    return `<section class="domain-block">
      <div class="domain-head"><h3>${esc(d.label)}</h3><span class="domain-raw">${formatScore(d.raw)}<small> از دامنهٔ ${formatScore(d.rawMin)}–${formatScore(d.rawMax)}</small></span></div>
      <table class="facet-table"><thead><tr><th>جنبه (facet)</th><th>نمرهٔ خام</th><th>دامنهٔ ممکن</th></tr></thead><tbody>
        ${d.facets.map(f => `<tr><td>${esc(f.label)}</td><td>${formatScore(f.raw)}</td><td>${formatScore(f.rawMin)}–${formatScore(f.rawMax)}</td></tr>`).join('')}
      </tbody></table>
    </section>`;
  }).join('');
  const body = `<div class="report-toolbar no-print">
      ${linkButton(`/invitations/${id}`, 'بازگشت به دعوت')}
      <button class="btn btn-primary" type="button" data-print>چاپ / ذخیره PDF</button>
    </div>
    <article class="report" aria-labelledby="report-title">
      <header class="report-head">
        <div><div class="eyebrow">گزارش نمرهٔ خام</div><h1 id="report-title">${esc(report.client.fullName)}</h1>
        <p class="muted">${esc(report.testLabel)} · ${ITEM_COUNT} عبارت</p></div>
        <dl class="kv"><dt>مرکز</dt><dd>${esc(report.centerName)}</dd><dt>تکمیل</dt><dd>${formatDateTime(report.invitation.completedAt)}</dd></dl>
      </header>
      <div class="alert alert-info"><span>${icon('info')}</span><span>${esc(REPORT_NOTICE)}</span></div>
      <section class="report-section"><h2>نمرات خام در پنج حوزه</h2>
        <div class="domain-grid">${DOMAIN_ORDER.map(code => {
          const d = scores.domains.find(x => x.code === code);
          return `<div class="domain-card"><span>${esc(d.label)}</span><strong>${formatScore(d.raw)}</strong><small>دامنه ${formatScore(d.rawMin)}–${formatScore(d.rawMax)}</small></div>`;
        }).join('')}</div>
      </section>
      <section class="report-section"><h2>جزئیات جنبه‌ها</h2>${domainBlocks}</section>
      <footer class="report-foot">
        <p>روش نمره‌گذاری: پاسخ‌های معکوس‌شونده (negative-keyed) برگردانده می‌شوند و نمرهٔ هر جنبه جمع ۱۰ عبارت آن است. ${esc('هیچ نمرهٔ هنجاری یا تفسیر خودکاری در این گزارش وجود ندارد.')}</p>
        <p class="hint">این سند محرمانه است و فقط برای استفادهٔ حرفه‌ای در مرکز تهیه شده است.</p>
      </footer>
    </article>`;
  return sendPage(req, res, { title: `گزارش ${report.client.fullName}`, body });
}));

module.exports = router;
