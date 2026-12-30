'use strict';

const express = require('express');
const { rateLimit } = require('express-rate-limit');
const state = require('../state');
const { takeFlash, setFlash, csrfToken } = require('../auth');
const { publicLayout, esc, field, button, progressBar, postForm } = require('../views');
const { asyncRoute } = require('../http');
const { findInvitationByToken, markStarted, saveAnswers, answeredItems, completeInvitation } = require('../services/invitations');
const { DomainError } = require('../services/errors');
const { ITEM_COUNT, PAGE_COUNT, PAGE_SIZE, TEST_LABEL, ANSWER_LABELS, itemsForPage } = require('../../lib/ipip');
const { formatNumber } = require('../../lib/format');

const router = express.Router();
const takeLimiter = rateLimit({ windowMs: 60 * 1000, limit: 180, standardHeaders: 'draft-7', legacyHeaders: false });

router.use('/take', (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  res.set('Referrer-Policy', 'no-referrer');
  next();
});

/** Client-facing page: no staff navigation and no client identity. */
function sendTake(req, res, { status = 200, title, inner, centerName = '' }) {
  const csrf = csrfToken(req);
  const flash = takeFlash(req);
  const header = centerName ? `<p class="take-center">${esc(centerName)}</p>` : '';
  const html = publicLayout({ title, body: `<section class="take-card">${header}${inner}</section>`, flash, variant: 'take', csrf });
  res.status(status).type('html').send(html);
}

function unavailable(req, res, title, message) {
  return sendTake(req, res, {
    status: 404,
    title,
    inner: `<h1>${esc(title)}</h1><p class="lead">${esc(message)}</p><p class="hint">اگر فکر می‌کنید این پیوند باید کار کند، با مرکز تماس بگیرید.</p>`,
  });
}

/** Resolves the token. Sends the appropriate page and returns null when the test cannot be taken. */
async function loadOpenInvitation(req, res) {
  const inv = await findInvitationByToken(state.pool, req.params.token);
  if (!inv || !inv.tenant_active) {
    unavailable(req, res, 'پیوند معتبر نیست', 'این پیوند پیدا نشد یا دیگر فعال نیست.');
    return null;
  }
  if (inv.status === 'revoked') {
    unavailable(req, res, 'این دعوت لغو شده است', 'مرکز این دعوت را لغو کرده است. برای دعوت جدید با مرکز تماس بگیرید.');
    return null;
  }
  if (inv.status === 'expired') {
    unavailable(req, res, 'مهلت این دعوت تمام شده است', 'برای ادامه، از مرکز درخواست دعوت جدید کنید.');
    return null;
  }
  if (inv.status === 'completed') {
    sendTake(req, res, {
      title: 'سپاس از همکاری شما',
      centerName: inv.center_name,
      inner: `<h1>آزمون تکمیل شد</h1><p class="lead">از همکاری شما سپاسگزاریم. پاسخ‌های شما به‌صورت محرمانه نزد مرکز ثبت شد.</p><p class="hint">نتیجهٔ آزمون در این صفحه نمایش داده نمی‌شود؛ بررسی آن با روان‌شناس مرکز است.</p>`,
    });
    return null;
  }
  return inv;
}

function pageOf(position) {
  return Math.floor((position - 1) / PAGE_SIZE) + 1;
}

async function answerMap(invitationId) {
  const rows = await answeredItems(state.pool, invitationId);
  return new Map(rows.map(r => [Number(r.item_no), Number(r.answer_value)]));
}

function progressHeader(answered, pageNo, title) {
  const pct = (answered / ITEM_COUNT) * 100;
  return `<div class="take-progress">
    <div class="take-progress-text"><span>${esc(title)}</span><span>${formatNumber(answered)} از ${formatNumber(ITEM_COUNT)} پاسخ</span></div>
    ${progressBar(pct, 'پیشرفت آزمون')}
    <div class="take-page-text">صفحهٔ ${formatNumber(pageNo)} از ${formatNumber(PAGE_COUNT)}</div>
  </div>`;
}

router.get('/take/:token', takeLimiter, asyncRoute(async (req, res) => {
  const inv = await loadOpenInvitation(req, res);
  if (!inv) return undefined;
  if (inv.status === 'started') {
    const answers = await answerMap(inv.id);
    if (answers.size >= ITEM_COUNT) return res.redirect(`/take/${req.params.token}/finish`);
    let page = 1;
    for (let p = 1; p <= PAGE_COUNT; p++) {
      const items = itemsForPage(p);
      if (items.some(it => !answers.has(it.sourceNum))) {
        page = p;
        break;
      }
    }
    return res.redirect(`/take/${req.params.token}/page/${page}`);
  }
  const body = `<h1>پرسشنامهٔ شخصیت</h1>
    <p class="lead">${ITEM_COUNT} عبارت کوتاه دربارهٔ رفتار و احساسات معمول شما. پاسخ درست یا نادرست وجود ندارد؛ هر عبارت را با توجه به میزان درست بودن آن برای خودتان انتخاب کنید.</p>
    <ul class="take-facts">
      <li>زمان تقریبی: ۲۰ تا ۳۰ دقیقه</li>
      <li>پاسخ‌های هر صفحه با ادامه ذخیره می‌شود.</li>
      <li>این آزمون برای بزرگسالان ۱۸ سال و بالاتر است.</li>
      <li>این ابزار تشخیص نمی‌دهد و جایگزین مشاوره یا تشخیص بالینی نیست.</li>
    </ul>
    ${postForm(`/take/${req.params.token}/start`, `
      ${field({ name: 'consent_ack', label: 'با آگاهی از هدف آزمون و محرمانگی پاسخ‌ها، رضایت می‌دهم.', type: 'checkbox', required: true })}
      ${field({ name: 'adult_ack', label: 'تأیید می‌کنم که ۱۸ سال یا بیشتر دارم.', type: 'checkbox', required: true })}
      <div class="form-actions">${button('شروع آزمون')}</div>`, { csrf: csrfToken(req), className: 'stack' })}`;
  return sendTake(req, res, { title: 'شروع آزمون', centerName: inv.center_name, inner: body });
}));

router.post('/take/:token/start', takeLimiter, asyncRoute(async (req, res) => {
  const inv = await loadOpenInvitation(req, res);
  if (!inv) return undefined;
  if (inv.status !== 'pending') return res.redirect(`/take/${req.params.token}`);
  if (req.body.consent_ack !== '1' || req.body.adult_ack !== '1') {
    setFlash(req, 'error', 'برای شروع، هر دو مورد رضایت و سن را تأیید کنید.');
    return res.redirect(`/take/${req.params.token}`);
  }
  await markStarted(state.pool, inv.id);
  return res.redirect(`/take/${req.params.token}/page/1`);
}));

router.get('/take/:token/page/:page', takeLimiter, asyncRoute(async (req, res) => {
  const inv = await loadOpenInvitation(req, res);
  if (!inv) return undefined;
  const page = Number(req.params.page);
  const items = itemsForPage(page);
  if (!items) return res.redirect(`/take/${req.params.token}`);
  if (inv.status !== 'started') return res.redirect(`/take/${req.params.token}`);

  const answers = await answerMap(inv.id);
  const answered = answers.size;
  const pageAnswered = items.filter(it => answers.has(it.sourceNum)).length;
  const questions = items.map(it => {
    const current = answers.get(it.sourceNum);
    const options = [1, 2, 3, 4, 5].map(v => `
      <label class="scale-option">
        <input type="radio" name="q${it.sourceNum}" value="${v}"${current === v ? ' checked' : ''}>
        <span class="scale-label"><b>${v}</b><small>${esc(ANSWER_LABELS[v])}</small></span>
      </label>`).join('');
    return `<fieldset class="question${current ? ' is-answered' : ''}">
      <legend><span class="q-no">${formatNumber(it.position)}</span><span class="q-text">${esc(it.text)}</span></legend>
      <div class="scale" role="radiogroup">${options}</div>
    </fieldset>`;
  }).join('');

  const prevBtn = page > 1
    ? `<button class="btn btn-secondary" type="submit" name="action" value="prev">← صفحهٔ قبل</button>` : '<span></span>';
  const nextLabel = page < PAGE_COUNT ? 'ذخیره و ادامه →' : 'مرور و پایان';
  const inner = `${progressHeader(answered, page, TEST_LABEL)}
    <p class="take-page-hint">برای هر عبارت یک گزینه انتخاب کنید. در این صفحه ${formatNumber(pageAnswered)} از ${formatNumber(PAGE_SIZE)} پاسخ ثبت شده است.</p>
    ${postForm(`/take/${req.params.token}/page/${page}`, `
      <div class="questions">${questions}</div>
      <div class="take-actions">
        ${prevBtn}
        <button class="btn btn-ghost" type="submit" name="action" value="save">ذخیرهٔ موقت</button>
        <button class="btn btn-primary" type="submit" name="action" value="next">${nextLabel}</button>
      </div>`, { csrf: csrfToken(req), className: 'take-form' })}`;
  return sendTake(req, res, { title: `صفحهٔ ${page}`, centerName: inv.center_name, inner });
}));

router.post('/take/:token/page/:page', takeLimiter, asyncRoute(async (req, res) => {
  const inv = await loadOpenInvitation(req, res);
  if (!inv) return undefined;
  const page = Number(req.params.page);
  const items = itemsForPage(page);
  const base = `/take/${req.params.token}`;
  if (!items) return res.redirect(base);
  if (inv.status !== 'started') return res.redirect(base);

  const entries = [];
  let invalid = false;
  for (const it of items) {
    const raw = req.body[`q${it.sourceNum}`];
    if (raw === undefined || raw === '') continue;
    const value = Number(raw);
    if (!Number.isInteger(value) || value < 1 || value > 5 || !/^[1-5]$/.test(String(raw))) {
      invalid = true;
      continue;
    }
    entries.push({ itemNo: it.sourceNum, value });
  }
  if (invalid) {
    setFlash(req, 'error', 'بعضی پاسخ‌ها نامعتبر بودند و ذخیره نشدند.');
  }
  try {
    await saveAnswers(state.pool, { invitationId: inv.id, entries });
  } catch (err) {
    if (err instanceof DomainError) {
      setFlash(req, 'error', err.message);
      return res.redirect(`${base}/page/${page}`);
    }
    throw err;
  }

  const action = String(req.body.action || 'save');
  if (action === 'prev') return res.redirect(`${base}/page/${Math.max(1, page - 1)}`);
  if (action === 'save') {
    if (!invalid) setFlash(req, 'success', 'پاسخ‌های این صفحه ذخیره شد.');
    return res.redirect(`${base}/page/${page}`);
  }
  // action === 'next': every item on this page must be answered before moving on.
  const answers = await answerMap(inv.id);
  const missing = items.filter(it => !answers.has(it.sourceNum)).length;
  if (missing > 0) {
    setFlash(req, 'error', `هنوز ${formatNumber(missing)} عبارت این صفحه بی‌پاسخ است.`);
    return res.redirect(`${base}/page/${page}`);
  }
  if (page < PAGE_COUNT) return res.redirect(`${base}/page/${page + 1}`);
  return res.redirect(`${base}/finish`);
}));

router.get('/take/:token/finish', takeLimiter, asyncRoute(async (req, res) => {
  const inv = await loadOpenInvitation(req, res);
  if (!inv) return undefined;
  if (inv.status !== 'started') return res.redirect(`/take/${req.params.token}`);
  const answers = await answerMap(inv.id);
  const missingPages = [];
  for (let p = 1; p <= PAGE_COUNT; p++) {
    const count = itemsForPage(p).filter(it => !answers.has(it.sourceNum)).length;
    if (count) missingPages.push({ page: p, count });
  }
  const complete = missingPages.length === 0;
  const inner = `${progressHeader(answers.size, PAGE_COUNT, TEST_LABEL)}
    <h1>${complete ? 'همهٔ پاسخ‌ها ثبت شده است' : 'هنوز آزمون کامل نیست'}</h1>
    ${complete
      ? `<p class="lead">با ثبت نهایی، آزمون تکمیل می‌شود و پاسخ‌ها دیگر قابل تغییر نیستند.</p>
         ${postForm(`/take/${req.params.token}/submit`, `<div class="form-actions"><button class="btn btn-primary btn-lg" type="submit">ثبت نهایی آزمون</button></div>`, { csrf: csrfToken(req), confirmText: 'پس از ثبت نهایی، پاسخ‌ها قابل تغییر نیستند. ادامه می‌دهید؟' })}`
      : `<p class="lead">لطفاً صفحه‌های زیر را کامل کنید:</p>
         <ul class="missing-list">${missingPages.map(m => `<li><a href="${takeBase(req)}/page/${m.page}">صفحهٔ ${formatNumber(m.page)}</a> · ${formatNumber(m.count)} عبارت بی‌پاسخ</li>`).join('')}</ul>`}`;
  return sendTake(req, res, { title: 'پایان آزمون', centerName: inv.center_name, inner });
}));

function takeBase(req) {
  return `/take/${req.params.token}`;
}

router.post('/take/:token/submit', takeLimiter, asyncRoute(async (req, res) => {
  const inv = await loadOpenInvitation(req, res);
  if (!inv) return undefined;
  if (inv.status !== 'started') return res.redirect(takeBase(req));
  try {
    await completeInvitation(state.pool, { invitationId: inv.id, actorId: null });
    return res.redirect(takeBase(req));
  } catch (err) {
    if (err instanceof DomainError) {
      setFlash(req, 'error', err.message);
      return res.redirect(`${takeBase(req)}/finish`);
    }
    throw err;
  }
}));

module.exports = router;
