'use strict';
const express = require('express');
const security = require('../security');
const db = require('../db');
const participants = require('../services/participants');
const attempts = require('../services/attempts');
const invites = require('../services/invites');
const { audit } = require('../services/audit');
const { DomainError } = require('../services/accounts');
const { BY_ID, ATTENTION_BY_ID } = require('../assessment/engine');
const { wrap, sendPage, flash, failBack } = require('../http');
const views = require('../views/public');

/** صفحات دارای توکن یا آزمون نباید در کش مرورگر یا Referer بمانند */
function sensitive(req, res, next) {
  res.set('Cache-Control', 'no-store');
  res.set('Referrer-Policy', 'no-referrer');
  res.set('X-Robots-Tag', 'noindex');
  next();
}

function requireParticipant(req, res, next) {
  if (!req.session || !req.session.participant) {
    return sendPage(req, res, { status: 403, title: 'نشست آزمون', content: views.expiredPage('نشست آزمون پیدا نشد. اگر آزمون را شروع کرده‌اید، همان QR را دوباره اسکن کنید یا از منشی مرکز کمک بگیرید.') });
  }
  return next();
}

function validateRegistration(body) {
  const fullName = security.clean(body.fullName, 160);
  const age = Number(security.normalizeDigits(security.clean(body.age, 4)));
  const phone = security.clean(security.normalizeDigits(body.phone || ''), 40);
  const email = security.clean(body.email, 190).toLowerCase();
  if (fullName.length < 2) throw new DomainError('لطفاً نام و نام خانوادگی را کامل وارد کنید.');
  if (!Number.isInteger(age) || age < 12 || age > 100) throw new DomainError('سن باید عددی بین ۱۲ تا ۱۰۰ باشد.');
  if (phone && !/^[0-9+\-\s()]{6,40}$/.test(phone)) throw new DomainError('شماره تماس معتبر نیست.');
  if (email && !security.isEmail(email)) throw new DomainError('ایمیل وارد شده معتبر نیست.');
  if (body.consentData !== '1' || body.consentNotDiagnosis !== '1') {
    throw new DomainError('برای ادامه، هر دو مورد رضایت را تأیید کنید.');
  }
  return { fullName, age, phone: phone || null, email: email || null };
}

module.exports = function participantRoutes() {
  const router = express.Router();
  router.use(['/join', '/test', '/done'], sensitive);

  router.get('/join/:token', wrap(async (req, res) => {
    const invite = await invites.findUsableInvite(req.params.token);
    if (!invite) {
      return sendPage(req, res, { status: 410, title: 'دعوت نامعتبر', content: views.invalidInvite() });
    }
    return sendPage(req, res, {
      title: 'ثبت‌نام آزمون',
      content: views.stepper(0) + views.registerPage({ csrf: security.csrfToken(req), invite, values: {} }),
      header: '',
    });
  }));

  router.post('/join/:token', security.limiters.join, wrap(async (req, res) => {
    const token = req.params.token;
    const back = `/join/${encodeURIComponent(token)}`;
    try {
      const data = validateRegistration(req.body);
      const result = await participants.registerThroughInvite(token, data);
      await audit({ centerId: result.centerId, action: 'participant.register', ip: req.ip, detail: 'ثبت‌نام مراجع از طریق دعوت' });
      await new Promise((resolve, reject) => req.session.regenerate((err) => (err ? reject(err) : resolve())));
      req.session.participant = { attemptId: result.attemptId, centerId: result.centerId, started: false };
      return res.redirect(303, '/test/start');
    } catch (err) {
      return failBack(req, res, back, err);
    }
  }));

  router.get('/test/start', requireParticipant, wrap(async (req, res) => {
    const state = await attempts.currentStep(req.session.participant.attemptId);
    if (state.state === 'completed') return res.redirect(303, '/done');
    if (state.state === 'expired') return sendPage(req, res, { title: 'آزمون', content: views.expiredPage('زمان این آزمون به پایان رسیده است. لطفاً از منشی مرکز کمک بگیرید.') });
    if (req.session.participant.started) return res.redirect(303, '/test');
    return sendPage(req, res, {
      title: 'دستورالعمل آزمون',
      content: views.stepper(1) + views.instructionsPage({ csrf: security.csrfToken(req) }),
    });
  }));

  router.post('/test/begin', requireParticipant, wrap(async (req, res) => {
    if (req.body.ready !== '1') {
      flash(req, 'warning', 'برای شروع، ابتدا تأیید کنید که دستورالعمل‌ها را خوانده‌اید.');
      return res.redirect(303, '/test/start');
    }
    req.session.participant.started = true;
    return res.redirect(303, '/test');
  }));

  router.get('/test', requireParticipant, wrap(async (req, res) => {
    if (!req.session.participant.started) return res.redirect(303, '/test/start');
    const state = await attempts.currentStep(req.session.participant.attemptId);
    if (state.state === 'completed') return res.redirect(303, '/done');
    if (state.state === 'expired') return sendPage(req, res, { title: 'آزمون', content: views.expiredPage('زمان این آزمون به پایان رسیده است.') });
    const item = state.kind === 'attention' ? ATTENTION_BY_ID.get(state.itemId) : BY_ID.get(state.itemId);
    if (!item) return sendPage(req, res, { status: 500, title: 'خطا', content: views.expiredPage('سؤال بعدی پیدا نشد. صفحه را تازه‌سازی کنید.') });
    return sendPage(req, res, {
      title: 'آزمون',
      content: views.stepper(2) + views.testPage({
        csrf: security.csrfToken(req),
        item,
        index: state.index,
        answeredCount: state.index - 1,
        isAttention: state.kind === 'attention',
      }),
      bodyClass: 'test-mode',
    });
  }));

  router.post('/test/answer', requireParticipant, security.limiters.answer, wrap(async (req, res) => {
    const itemId = Number(req.body.itemId);
    const value = Number(req.body.value);
    if (!Number.isInteger(itemId) || !Number.isInteger(value) || value < 1 || value > 5) {
      flash(req, 'warning', 'پاسخ نامعتبر بود. لطفاً یکی از گزینه‌ها را انتخاب کنید.');
      return res.redirect(303, '/test');
    }
    try {
      const result = await attempts.submitAnswer(req.session.participant.attemptId, itemId, value);
      return res.redirect(303, result.done ? '/done' : '/test');
    } catch (err) {
      return failBack(req, res, '/test', err);
    }
  }));

  /** رویدادهای امنیتی: خروج از صفحه، کپی، کلید میان‌بر، و… (فقط شمارنده‌ی نشانه) */
  router.post('/test/event', requireParticipant, security.limiters.answer, wrap(async (req, res) => {
    await attempts.recordIntegrityEvent(req.session.participant.attemptId, security.clean(req.body.type, 40));
    res.status(204).end();
  }));

  router.get('/done', requireParticipant, wrap(async (req, res) => {
    const row = await db.one('SELECT status FROM attempts WHERE id = ?', [req.session.participant.attemptId]);
    if (!row) return sendPage(req, res, { title: 'آزمون', content: views.expiredPage('آزمون پیدا نشد.') });
    if (row.status === 'in_progress') return res.redirect(303, '/test');
    delete req.session.participant;
    if (row.status === 'expired') return sendPage(req, res, { title: 'آزمون', content: views.expiredPage('زمان این آزمون به پایان رسیده است.') });
    return sendPage(req, res, { title: 'پایان آزمون', content: views.stepper(3) + views.finishPage() });
  }));

  return router;
};
