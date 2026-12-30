'use strict';

const express = require('express');
const state = require('../state');
const { requireUser } = require('../auth');
const { sendPage } = require('../render');
const { pageHeader, statCard, progressBar, dataTable, badge, linkButton, emptyState, esc, icon } = require('../views');
const { asyncRoute } = require('../http');
const { listCenters, getActivePlan } = require('../services/centers');
const { expireOverdue, listInvitations } = require('../services/invitations');
const { formatNumber, formatDate, statusLabel, statusTone } = require('../../lib/format');
const { ITEM_COUNT, TEST_LABEL } = require('../../lib/ipip');

const router = express.Router();

function planPanel(plan) {
  if (!plan) {
    return `<section class="panel"><h2>بستهٔ آزمون</h2>${emptyState('هنوز بستهٔ فعالی برای این مرکز ثبت نشده است. با مدیر سامانه تماس بگیرید.')}</section>`;
  }
  const pct = plan.completed_test_limit ? (plan.completed_tests / plan.completed_test_limit) * 100 : 0;
  return `<section class="panel plan-panel">
    <div class="panel-head"><div><h2>بستهٔ آزمون</h2><p class="muted">${esc(plan.name)}</p></div>${plan.expired ? badge('منقضی', 'red') : badge('فعال', 'green')}</div>
    <div class="quota"><strong>${formatNumber(plan.completed_tests)}</strong><span> از ${formatNumber(plan.completed_test_limit)} آزمون تکمیل‌شده</span></div>
    ${progressBar(pct, 'مصرف بسته')}
    <dl class="kv"><dt>باقی‌مانده</dt><dd>${formatNumber(plan.remaining)}</dd><dt>اعتبار تا</dt><dd>${plan.expires_on ? formatDate(plan.expires_on + 'T00:00:00Z') : 'بدون انقضا'}</dd></dl>
    <p class="hint">هر آزمون تکمیل‌شده یک واحد مصرف می‌کند. دعوت‌های باز تا زمان تکمیل یا انقضا، سهمیه را رزرو می‌کنند.</p>
  </section>`;
}

function invitationRows(rows) {
  return rows.map(r => `<td><a href="/clients/${r.client_id}">${esc(r.full_name)}</a></td>
    <td>${esc(TEST_LABEL)}</td>
    <td>${badge(statusLabel(r.status), statusTone(r.status))}</td>
    <td>${formatDate(r.created_at)}</td>
    <td><a class="table-link" href="/invitations/${r.id}">جزئیات</a></td>`);
}

router.get('/', requireUser, asyncRoute(async (req, res) => {
  const u = req.user;
  if (u.role === 'superadmin') {
    const centers = await listCenters(state.pool);
    const used = centers.reduce((s, c) => s + Number(c.completed_tests || 0), 0);
    const limit = centers.reduce((s, c) => s + Number(c.completed_test_limit || 0), 0);
    const body = `${pageHeader({ eyebrow: 'مدیریت سامانه', title: 'نمای کلی', subtitle: 'مراکز، بسته‌ها و مصرف کلی آزمون‌ها. داده‌های مراجعان در این بخش نمایش داده نمی‌شود.', actions: linkButton('/centers/new', 'افزودن مرکز', 'primary') })}
      <div class="stats-grid">
        ${statCard({ label: 'مراکز ثبت‌شده', value: formatNumber(centers.length), hint: 'هر مرکز فضای مستقل دارد', tone: 'blue', iconName: 'building' })}
        ${statCard({ label: 'آزمون‌های تکمیل‌شده', value: formatNumber(used), hint: `از ${formatNumber(limit)} واحد بسته‌ها`, tone: 'green', iconName: 'chart' })}
      </div>
      <section class="panel"><div class="panel-head"><h2>وضعیت مراکز</h2>${linkButton('/centers', 'مدیریت مراکز')}</div>${dataTable(
        ['مرکز', 'بسته', 'مصرف', 'کاربران'],
        centers.slice(0, 8).map(c => `<td>${esc(c.name)}</td><td>${esc(c.plan_name || 'بدون بسته')}</td><td>${formatNumber(c.completed_tests)} / ${formatNumber(c.completed_test_limit)}</td><td>${formatNumber(c.user_count)}</td>`),
        'هنوز مرکزی ثبت نشده است.'
      )}</section>`;
    return sendPage(req, res, { title: 'نمای کلی', body });
  }

  await expireOverdue(state.pool, u.tenant_id);
  const plan = await getActivePlan(state.pool, u.tenant_id);
  const [counts] = await state.pool.execute(
    `SELECT
       (SELECT COUNT(*) FROM clients WHERE tenant_id = ?) AS clients,
       (SELECT COUNT(*) FROM invitations WHERE tenant_id = ? AND status = 'completed') AS completed,
       (SELECT COUNT(*) FROM invitations WHERE tenant_id = ? AND status IN ('pending','started')) AS open_count`,
    [u.tenant_id, u.tenant_id, u.tenant_id]
  );
  const recent = await listInvitations(state.pool, u.tenant_id, { limit: 6 });
  const canReport = ['admin', 'psychologist'].includes(u.role);
  const body = `${pageHeader({
    eyebrow: 'نمای کلی مرکز',
    title: `سلام، ${u.name}`,
    subtitle: 'وضعیت مراجعان، دعوت‌های باز و مصرف بستهٔ آزمون.',
    actions: linkButton('/invitations/new', `${icon('plus')}<span>دعوت جدید</span>`, 'primary'),
  })}
    <div class="stats-grid">
      ${statCard({ label: 'مراجعان', value: formatNumber(counts[0].clients), hint: 'پرونده‌های ثبت‌شده', tone: 'blue', iconName: 'folder' })}
      ${statCard({ label: 'دعوت‌های باز', value: formatNumber(counts[0].open_count), hint: 'در انتظار یا در حال انجام', tone: 'amber', iconName: 'link' })}
      ${statCard({ label: 'آزمون‌های تکمیل‌شده', value: formatNumber(counts[0].completed), hint: 'کل دوره‌ها', tone: 'green', iconName: 'chart' })}
    </div>
    <div class="two-col">
      <section class="panel">
        <div class="panel-head"><h2>دعوت‌های اخیر</h2>${linkButton('/invitations', 'همه')}</div>
        ${dataTable(['مراجع', 'آزمون', 'وضعیت', 'ایجاد', ''], invitationRows(recent), 'هنوز دعوتی ثبت نشده است.')}
      </section>
      <div class="side-stack">
        ${planPanel(plan)}
        <section class="panel notice-panel">
          <h2>${icon('info')}<span>یادداشت روش‌شناختی</span></h2>
          <p>IPIP-NEO-300 با ${formatNumber(ITEM_COUNT)} عبارت، ابزاری مبتنی بر IPIP است و جایگزین رسمی NEO-PI-R نیست. ترجمهٔ فارسی هنوز اعتبارسنجی نشده و خروجی آن فقط <b>نمرهٔ خام توصیفی</b> است؛ هنجار، صدک یا تشخیص تولید نمی‌شود.</p>
          ${canReport ? '<p class="hint">گزارش‌ها برای تفسیر حرفه‌ای روان‌شناس طراحی شده‌اند.</p>' : ''}
        </section>
      </div>
    </div>`;
  return sendPage(req, res, { title: 'نمای کلی', body });
}));

module.exports = router;
