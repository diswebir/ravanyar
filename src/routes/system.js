'use strict';
const express = require('express');
const { sendPage, wrap } = require('../http');
const { landingPage, notFoundPage } = require('../views/public');
const { dashboardFor } = require('../navigation');

/** صفحه‌ی اصلی. این روتر باید آخر از همه‌ی روترهای برنامه نصب شود (شامل fallback 404). */
module.exports = function systemRoutes(ctx) {
  const router = express.Router();

  router.get('/', wrap(async (req, res) => {
    if (!ctx.isInstalled()) return res.redirect(303, '/install');
    if (req.user) return res.redirect(303, dashboardFor(req.user));
    return sendPage(req, res, { title: 'خانه', content: landingPage(), mode: 'public' });
  }));

  router.use((req, res) => sendPage(req, res, { status: 404, title: 'یافت نشد', content: notFoundPage(), mode: 'public' }));

  return router;
};
