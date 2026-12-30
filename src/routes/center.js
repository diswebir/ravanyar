'use strict';
const express = require('express');
const QRCode = require('qrcode');
const db = require('../db');
const security = require('../security');
const accounts = require('../services/accounts');
const invites = require('../services/invites');
const participants = require('../services/participants');
const attempts = require('../services/attempts');
const { audit, listCenterAudit } = require('../services/audit');
const { parseCodes, getAssessment } = require('../services/assessments');
const { scoreAttempt } = require('../assessment/score');
const { wrap, sendStaff, flash, failBack, sendPage } = require('../http');
const { requireUser, requireCenterUser } = require('../middleware/auth');
const { can } = require('../permissions');
const { ROLE_LABEL } = require('../views/layout');
const views = require('../views/center');
const { reportPage } = require('../views/report');
const { notFoundPage } = require('../views/public');

const PAGE_SIZE = 25;

function publicBase(req, ctx) {
  const configured = ctx.state.publicUrl;
  if (configured) return configured;
  return `${req.protocol}://${req.get('host')}`;
}

function guard(...perms) {
  return (req, res, next) => {
    if (!perms.some((p) => can(req.user, p))) {
      return sendStaff(req, res, {
        status: 403,
        title: 'دسترسی ندارید',
        content: '<section class="card narrow center-text"><h1>دسترسی ندارید</h1><p>نقش شما اجازه‌ی این بخش را ندارد.</p></section>',
      });
    }
    return next();
  };
}

module.exports = function centerRoutes(ctx) {
  const router = express.Router();
  const centerOnly = [requireUser, requireCenterUser];

  /* ---------- داشبورد ---------- */
  router.get('/center', ...centerOnly, wrap(async (req, res) => {
    const centerId = req.user.center_id;
    const center = await accounts.getCenter(centerId);
    if (!center) return res.status(404).end();
    const usage = await accounts.centerUsage(centerId);
    const recent = await attempts.recentAttemptsForCenter(centerId, 50);
    sendStaff(req, res, {
      title: 'داشبورد مرکز',
      content: views.dashboardPage({
        center,
        usage,
        limit: center.max_participants,
        recent,
        role: req.user.role,
        canReport: can(req.user, 'viewReports'),
      }),
      activePath: '/center',
    });
  }));

  /* ---------- دعوت و QR ---------- */
  router.get('/center/invites', ...centerOnly, guard('invite'), wrap(async (req, res) => {
    const centerId = req.user.center_id;
    const center = await accounts.getCenter(centerId);
    const list = await invites.listInvites(centerId);
    const assessments = parseCodes(center.assessments).map(getAssessment).filter(Boolean);
    sendStaff(req, res, {
      title: 'دعوت و QR',
      content: views.invitesPage({
        csrf: security.csrfToken(req),
        invites: list,
        assessments,
        canCreate: true,
        justCreated: null,
        centerActive: center.status === 'active',
      }),
      activePath: '/center/invites',
    });
  }));

  router.post('/center/invites', ...centerOnly, guard('invite'), wrap(async (req, res) => {
    try {
      const created = await invites.createInvite({
        centerId: req.user.center_id,
        assessmentCode: security.clean(req.body.assessmentCode, 40),
        createdBy: req.user.id,
        publicUrl: publicBase(req, ctx),
      });
      await audit({ centerId: req.user.center_id, userId: req.user.id, action: 'invite.create', ip: req.ip, detail: `دعوت شماره ${created.id}` });
      return res.redirect(303, `/center/invites/${created.id}/qr`);
    } catch (err) {
      return failBack(req, res, '/center/invites', err);
    }
  }));

  router.get('/center/invites/:id/qr', ...centerOnly, guard('invite'), wrap(async (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.set('Referrer-Policy', 'no-referrer');
    const found = await invites.getActiveInviteUrl(req.user.center_id, Number(req.params.id), publicBase(req, ctx));
    const center = await accounts.getCenter(req.user.center_id);
    if (!found) {
      return sendStaff(req, res, {
        title: 'QR در دسترس نیست',
        content: '<section class="card narrow center-text"><h1>این QR دیگر فعال نیست</h1><p>دعوت استفاده شده، منقضی یا لغو شده است.</p><a class="btn btn-primary" href="/center/invites">بازگشت به دعوت‌ها</a></section>',
        activePath: '/center/invites',
      });
    }
    const qrDataUrl = await QRCode.toDataURL(found.url, { width: 420, margin: 2, errorCorrectionLevel: 'M' });
    const testTitle = (getAssessment(found.invite.assessment_code) || { title: 'آزمون' }).title;
    return sendPage(req, res, {
      mode: 'print',
      title: 'QR آزمون',
      content: views.qrPrintPage({
        center: center.name,
        testTitle,
        qrDataUrl,
        url: found.url,
        expiresAt: found.invite.expires_at,
      }),
    });
  }));

  router.post('/center/invites/:id/revoke', ...centerOnly, guard('invite'), wrap(async (req, res) => {
    try {
      const ok = await invites.revokeInvite(req.user.center_id, Number(req.params.id));
      if (ok) await audit({ centerId: req.user.center_id, userId: req.user.id, action: 'invite.revoke', ip: req.ip, detail: `دعوت شماره ${req.params.id}` });
      flash(req, ok ? 'success' : 'warning', ok ? 'QR لغو شد.' : 'این دعوت دیگر قابل لغو نیست.');
      return res.redirect(303, '/center/invites');
    } catch (err) {
      return failBack(req, res, '/center/invites', err);
    }
  }));

  /* ---------- مراجعین ---------- */
  router.get('/center/clients', ...centerOnly, guard('viewClients'), wrap(async (req, res) => {
    const centerId = req.user.center_id;
    const q = security.clean(req.query.q, 100);
    const page = Math.max(1, Math.floor(Number(req.query.page) || 1));
    const total = await participants.countParticipants(centerId, q);
    const rows = await participants.listParticipants(centerId, { q, limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE });
    sendStaff(req, res, {
      title: 'مراجعین',
      content: views.clientsPage({ rows, q, total, page, pages: Math.max(1, Math.ceil(total / PAGE_SIZE)), role: req.user.role }),
      activePath: '/center/clients',
    });
  }));

  router.get('/center/clients/:id', ...centerOnly, guard('viewClients'), wrap(async (req, res) => {
    const centerId = req.user.center_id;
    const participant = await participants.getParticipant(centerId, Number(req.params.id));
    if (!participant) return sendStaff(req, res, { status: 404, title: 'یافت نشد', content: notFoundPage() });
    const list = await participants.participantAttempts(centerId, participant.id);
    sendStaff(req, res, {
      title: participant.full_name,
      content: views.clientDetailPage({
        participant,
        attempts: list,
        canReport: can(req.user, 'viewReports'),
        canDelete: can(req.user, 'deleteClient'),
        csrf: security.csrfToken(req),
      }),
      activePath: '/center/clients',
    });
  }));

  router.post('/center/clients/:id/delete', ...centerOnly, guard('deleteClient'), wrap(async (req, res) => {
    try {
      const ok = await participants.deleteParticipant(req.user.center_id, Number(req.params.id));
      if (!ok) throw new accounts.DomainError('پرونده پیدا نشد.', 404);
      await audit({ centerId: req.user.center_id, userId: req.user.id, action: 'client.delete', ip: req.ip, detail: `پرونده‌ی شماره ${req.params.id} حذف شد` });
      flash(req, 'success', 'پرونده‌ی مراجع به‌طور کامل حذف شد.');
      return res.redirect(303, '/center/clients');
    } catch (err) {
      return failBack(req, res, '/center/clients', err);
    }
  }));

  /* ---------- گزارش ---------- */
  router.get('/center/reports/:attemptId', ...centerOnly, guard('viewReports'), wrap(async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const centerId = req.user.center_id;
    const attempt = await attempts.completedAttemptForCenter(centerId, Number(req.params.attemptId));
    if (!attempt || attempt.status !== 'completed') {
      return sendStaff(req, res, { status: 404, title: 'گزارش پیدا نشد', content: '<section class="card narrow"><h1>گزارش آماده نیست</h1><p>این آزمون هنوز کامل نشده یا پیدا نشد.</p></section>' });
    }
    const answers = await attempts.answersOf(attempt.id);
    const result = scoreAttempt({ seed: attempt.seed, answers, integrityEvents: attempt.integrity_events });
    await audit({ centerId, userId: req.user.id, action: 'report.view', ip: req.ip, detail: `گزارش آزمون ${attempt.id}` });
    const center = await accounts.getCenter(centerId);
    return sendStaff(req, res, {
      title: `گزارش ${attempt.full_name}`,
      content: reportPage({
        attempt,
        result,
        centerName: center.name,
        backHref: `/center/clients/${attempt.participant_id}`,
      }),
      activePath: '/center/clients',
      bodyClass: 'report-mode',
    });
  }));

  /* ---------- کاربران مرکز ---------- */
  router.get('/center/staff', ...centerOnly, guard('manageStaff'), wrap(async (req, res) => {
    const users = await accounts.listCenterUsers(req.user.center_id);
    sendStaff(req, res, {
      title: 'کاربران مرکز',
      content: views.staffPage({ users, csrf: security.csrfToken(req), roles: accounts.STAFF_ROLES, ROLE: ROLE_LABEL }),
      activePath: '/center/staff',
    });
  }));

  router.post('/center/staff', ...centerOnly, guard('manageStaff'), wrap(async (req, res) => {
    try {
      const id = await accounts.createStaff(req.user.center_id, req.body);
      await audit({ centerId: req.user.center_id, userId: req.user.id, action: 'staff.create', ip: req.ip, detail: `کاربر ${id} با نقش ${req.body.role}` });
      flash(req, 'success', 'کاربر جدید ایجاد شد.');
      return res.redirect(303, '/center/staff');
    } catch (err) {
      return failBack(req, res, '/center/staff', err);
    }
  }));

  router.post('/center/staff/:id/toggle', ...centerOnly, guard('manageStaff'), wrap(async (req, res) => {
    const targetId = Number(req.params.id);
    try {
      if (targetId === req.user.id) throw new accounts.DomainError('نمی‌توانید حساب خودتان را غیرفعال کنید.');
      const target = await db.one('SELECT is_active FROM users WHERE id = ? AND center_id = ?', [targetId, req.user.center_id]);
      if (!target) throw new accounts.DomainError('کاربر پیدا نشد.', 404);
      await accounts.setStaffActive(req.user.center_id, targetId, !target.is_active);
      await audit({ centerId: req.user.center_id, userId: req.user.id, action: 'staff.toggle', ip: req.ip, detail: `کاربر ${targetId}` });
      return res.redirect(303, '/center/staff');
    } catch (err) {
      return failBack(req, res, '/center/staff', err);
    }
  }));

  router.post('/center/staff/:id/password', ...centerOnly, guard('manageStaff'), wrap(async (req, res) => {
    const targetId = Number(req.params.id);
    try {
      await accounts.resetStaffPassword(req.user.center_id, targetId, req.body.password);
      await audit({ centerId: req.user.center_id, userId: req.user.id, action: 'staff.password', ip: req.ip, detail: `کاربر ${targetId}` });
      flash(req, 'success', 'رمز کاربر تغییر کرد.');
      return res.redirect(303, '/center/staff');
    } catch (err) {
      return failBack(req, res, '/center/staff', err);
    }
  }));

  /* ---------- فعالیت مرکز ---------- */
  router.get('/center/activity', ...centerOnly, guard('viewActivity'), wrap(async (req, res) => {
    const rows = await listCenterAudit(req.user.center_id, 200);
    sendStaff(req, res, {
      title: 'فعالیت‌های مرکز',
      content: views.centerActivityPage({ rows }),
      activePath: '/center/activity',
    });
  }));

  return router;
};

