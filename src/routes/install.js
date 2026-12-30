'use strict';
const express = require('express');
const db = require('../db');
const security = require('../security');
const installer = require('../services/installer');
const { getOrCreateSetupToken, removeSetupToken } = require('../config');
const { DomainError } = require('../services/accounts');
const { sendPage, wrap } = require('../http');
const { installGate, installWizard, installDone } = require('../views/public');

module.exports = function installRoutes(ctx) {
  const router = express.Router();

  router.get('/install', wrap(async (req, res) => {
    if (ctx.isInstalled()) {
      return sendPage(req, res, { title: 'نصب', content: installGate(ctx.state.installedAt), mode: 'public' });
    }
    getOrCreateSetupToken(ctx.paths.setupToken);
    return sendPage(req, res, {
      title: 'ویزارد نصب',
      content: installWizard({ csrf: security.csrfToken(req), defaults: { host: 'localhost', port: '3306', publicUrl: `${req.protocol}://${req.get('host')}` } }),
      mode: 'public',
    });
  }));

  router.post('/install', security.limiters.install, wrap(async (req, res) => {
    if (ctx.isInstalled()) {
      return sendPage(req, res, { title: 'نصب', content: installGate(ctx.state.installedAt), mode: 'public' });
    }
    const expected = getOrCreateSetupToken(ctx.paths.setupToken);
    const given = security.clean(req.body.setupToken, 40).toUpperCase();
    const defaults = { ...req.body };
    delete defaults.password;
    delete defaults.adminPassword;
    if (!given || !security.safeEqual(given, expected)) {
      return sendPage(req, res, {
        status: 403,
        title: 'ویزارد نصب',
        content: installWizard({ csrf: security.csrfToken(req), defaults, errorText: 'کد راه‌اندازی درست نیست. آن را از فایل storage/setup-token.txt در File Manager کپی کنید.' }),
        mode: 'public',
      });
    }
    try {
      await installer.install(req.body, { configFile: ctx.paths.config });
      await ctx.onInstalled();
      removeSetupToken(ctx.paths.setupToken);
      return sendPage(req, res, { title: 'نصب انجام شد', content: installDone(), mode: 'public' });
    } catch (err) {
      if (err instanceof DomainError) {
        return sendPage(req, res, { status: 400, title: 'ویزارد نصب', content: installWizard({ csrf: security.csrfToken(req), defaults, errorText: err.message }), mode: 'public' });
      }
      console.error('[install]', err && err.code ? err.code : '', err && err.message);
      return sendPage(req, res, {
        status: 400,
        title: 'ویزارد نصب',
        content: installWizard({ csrf: security.csrfToken(req), defaults, errorText: db.describeDbError(err) }),
        mode: 'public',
      });
    }
  }));

  return router;
};
