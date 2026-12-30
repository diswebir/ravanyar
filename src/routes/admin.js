'use strict';
const express = require('express');
const db = require('../db');
const security = require('../security');
const accounts = require('../services/accounts');
const { audit, listGlobalAudit, listCenterAudit } = require('../services/audit');
const { wrap, sendStaff, flash, failBack } = require('../http');
const { requireUser, requireRole } = require('../middleware/auth');
const { dashboardPage, centerDetailPage, packagesPage, activityPage } = require('../views/admin');

module.exports = function adminRoutes() {
  const router = express.Router();
  const adminOnly = [requireUser, requireRole('admin')];

  router.get('/admin', ...adminOnly, wrap(async (req, res) => {
    const centers = await accounts.listCenters();
    const packages = await accounts.listPackages();
    const [counts] = await db.query(`SELECT
        (SELECT COUNT(*) FROM participants) AS participants,
        (SELECT COUNT(*) FROM attempts WHERE status = 'completed') AS completed,
        (SELECT COUNT(*) FROM invites WHERE used_at IS NULL AND revoked_at IS NULL AND expires_at > ?) AS open_invites`, [new Date()]);
    const stats = {
      centers: centers.length,
      activeCenters: centers.filter((c) => c.status === 'active').length,
      participants: Number(counts.participants),
      completed: Number(counts.completed),
      openInvites: Number(counts.open_invites),
    };
    const auditRows = await listGlobalAudit(12);
    sendStaff(req, res, {
      title: 'داشبورد مدیر',
      content: dashboardPage({ centers, stats, csrf: security.csrfToken(req), packages, auditRows }),
      activePath: '/admin',
    });
  }));

  router.post('/admin/centers', ...adminOnly, wrap(async (req, res) => {
    try {
      const { centerId } = await accounts.createCenter(req.body);
      await audit({ centerId, userId: req.user.id, action: 'center.create', ip: req.ip, detail: 'ایجاد مرکز و مدیر اصلی' });
      flash(req, 'success', 'مرکز با موفقیت ایجاد شد.');
      return res.redirect(303, `/admin/centers/${centerId}`);
    } catch (err) {
      return failBack(req, res, '/admin', err);
    }
  }));

  router.get('/admin/centers/:id', ...adminOnly, wrap(async (req, res) => {
    const centerId = Number(req.params.id);
    const center = await accounts.getCenter(centerId);
    if (!center) return res.status(404).end();
    const usage = await accounts.centerUsage(centerId);
    const users = await accounts.listCenterUsers(centerId);
    const packages = await accounts.listPackages();
    const auditRows = await listCenterAudit(centerId, 60);
    sendStaff(req, res, {
      title: center.name,
      content: centerDetailPage({ center, usage, packages, users, auditRows, csrf: security.csrfToken(req) }),
      activePath: '/admin',
    });
  }));

  router.post('/admin/centers/:id', ...adminOnly, wrap(async (req, res) => {
    const centerId = Number(req.params.id);
    const back = `/admin/centers/${centerId}`;
    try {
      await accounts.updateCenter(centerId, req.body);
      await audit({ centerId, userId: req.user.id, action: 'center.update', ip: req.ip, detail: `بسته یا وضعیت تغییر کرد (${req.body.status === 'suspended' ? 'تعلیق' : 'فعال'})` });
      flash(req, 'success', 'تغییرات ذخیره شد.');
      return res.redirect(303, back);
    } catch (err) {
      return failBack(req, res, back, err);
    }
  }));

  router.post('/admin/centers/:id/reset-manager', ...adminOnly, wrap(async (req, res) => {
    const centerId = Number(req.params.id);
    const back = `/admin/centers/${centerId}`;
    try {
      const manager = await db.one("SELECT id FROM users WHERE center_id = ? AND role = 'manager' AND is_active = 1 ORDER BY id LIMIT 1", [centerId]);
      if (!manager) throw new accounts.DomainError('مدیر فعالی برای این مرکز پیدا نشد.', 404);
      await accounts.resetStaffPassword(centerId, manager.id, req.body.password);
      await audit({ centerId, userId: req.user.id, action: 'password.reset.manager', ip: req.ip });
      flash(req, 'success', 'رمز مدیر مرکز تغییر کرد.');
      return res.redirect(303, back);
    } catch (err) {
      return failBack(req, res, back, err);
    }
  }));

  router.get('/admin/packages', ...adminOnly, wrap(async (req, res) => {
    const packages = await accounts.listPackages();
    sendStaff(req, res, { title: 'بسته‌ها', content: packagesPage({ packages, csrf: security.csrfToken(req) }), activePath: '/admin/packages' });
  }));

  router.post('/admin/packages', ...adminOnly, wrap(async (req, res) => {
    try {
      const id = await accounts.createPackage(req.body);
      await audit({ userId: req.user.id, action: 'package.create', ip: req.ip, detail: `بسته‌ی ${id}` });
      flash(req, 'success', 'بسته ثبت شد.');
      return res.redirect(303, '/admin/packages');
    } catch (err) {
      return failBack(req, res, '/admin/packages', err);
    }
  }));

  router.post('/admin/packages/:id', ...adminOnly, wrap(async (req, res) => {
    const id = Number(req.params.id);
    try {
      await accounts.updatePackage(id, { ...req.body, isActive: req.body.isActive === '1' });
      await audit({ userId: req.user.id, action: 'package.update', ip: req.ip, detail: `بسته‌ی ${id}` });
      flash(req, 'success', 'بسته به‌روزرسانی شد.');
      return res.redirect(303, '/admin/packages');
    } catch (err) {
      return failBack(req, res, '/admin/packages', err);
    }
  }));

  router.get('/admin/activity', ...adminOnly, wrap(async (req, res) => {
    const rows = await listGlobalAudit(200);
    sendStaff(req, res, { title: 'فعالیت سامانه', content: activityPage({ rows }), activePath: '/admin/activity' });
  }));

  return router;
};
