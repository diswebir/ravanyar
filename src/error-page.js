'use strict';
const { sendPage } = require('./http');
const { esc } = require('./views/html');

/** صفحه‌ی خطای عمومی و فارسی؛ هیچ جزئیات فنی به کاربر نمایش داده نمی‌شود */
function renderErrorPage(req, res, status, title, message) {
  if (res.headersSent) return undefined;
  return sendPage(req, res, {
    status,
    title,
    content: `<section class="card narrow center-text"><h1>${esc(title)}</h1><p>${esc(message)}</p><p><a class="btn btn-ghost" href="/">بازگشت به صفحه‌ی اصلی</a></p></section>`,
    mode: 'public',
  });
}

module.exports = { renderErrorPage };
