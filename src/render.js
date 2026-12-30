'use strict';

const { appLayout, publicLayout, emptyState } = require('./views');
const { csrfToken, takeFlash } = require('./auth');

/** Sends a full HTML page. Signed-in users get the staff layout; others get the public layout. */
function sendPage(req, res, { status = 200, title, body, path }) {
  const csrf = csrfToken(req);
  const flash = takeFlash(req);
  const html = req.user
    ? appLayout({ title, user: req.user, csrf, body, flash, path: path || req.path })
    : publicLayout({ title, body, flash, csrf });
  res.status(status).type('html').send(html);
}

function sendError(req, res, status, title, message) {
  sendPage(req, res, {
    status,
    title,
    body: `<section class="panel panel-center">${emptyState(message)}<p><a class="btn btn-secondary" href="${req.user ? '/' : '/login'}">بازگشت</a></p></section>`,
  });
}

module.exports = { sendPage, sendError };
