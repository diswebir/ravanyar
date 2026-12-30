'use strict';
const { esc, csrfField } = require('./html');

const ROLE_LABEL = { admin: 'مدیر سامانه', manager: 'مدیر مرکز', secretary: 'منشی', specialist: 'متخصص' };

function flashHtml(flash) {
  if (!flash || !flash.text) return '';
  const tone = ['success', 'danger', 'warning', 'info'].includes(flash.tone) ? flash.tone : 'info';
  return `<div class="alert alert-${tone}" role="${tone === 'danger' ? 'alert' : 'status'}">${esc(flash.text)}</div>`;
}

function navHtml(nav, activePath) {
  return nav.map((item) => {
    const active = activePath === item.href || (item.href !== '/' && activePath.startsWith(`${item.href}/`));
    return `<a class="nav-link${active ? ' is-active' : ''}" href="${esc(item.href)}"${active ? ' aria-current="page"' : ''}>
      <span class="nav-icon" aria-hidden="true">${esc(item.icon || '•')}</span><span>${esc(item.label)}</span></a>`;
  }).join('');
}

function head(title) {
  return `<!doctype html>
<html lang="fa" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<title>${esc(title)} · روان‌سنج</title>
<link rel="preload" href="/static/fonts/Vazirmatn-variable.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/static/css/app.css">
</head>`;
}

/**
 * قالب اصلی.
 * mode: 'staff' (با منوی کناری) | 'public' (صفحات عمومی) | 'participant' (مسیر آزمون) | 'print'
 */
function layout({ title, content, mode = 'public', user = null, centerName = '', nav = [], activePath = '', flash = null, csrf = '', header = '', bodyClass = '' }) {
  const body = [];
  if (mode === 'staff') {
    body.push(`<div class="shell">
  <aside class="sidebar" aria-label="منوی اصلی">
    <a class="brand" href="${user && user.role === 'admin' ? '/admin' : '/center'}"><span class="brand-mark" aria-hidden="true">ر</span><span><b>روان‌سنج</b><small>سامانه‌ی آزمون‌های روان‌شناسی</small></span></a>
    ${centerName ? `<div class="center-chip">${esc(centerName)}</div>` : ''}
    <nav class="nav">${navHtml(nav, activePath)}</nav>
    <div class="user-box">
      <div class="user-name">${esc(user ? user.full_name : '')}</div>
      <div class="user-role">${esc(user ? ROLE_LABEL[user.role] || user.role : '')}</div>
      <form method="post" action="/logout" class="inline-form">${csrfField(csrf)}<button class="btn btn-ghost btn-block" type="submit">خروج از حساب</button></form>
    </div>
  </aside>
  <div class="main-wrap">
    <header class="topbar"><div class="topbar-title">${header}</div></header>
    <main id="main" class="main${bodyClass ? ` ${esc(bodyClass)}` : ''}" tabindex="-1">${flashHtml(flash)}${content}</main>
    <footer class="footer">روان‌سنج · نسخه‌ی MVP · ابزار کمکی؛ جایگزین تشخیص بالینی نیست.</footer>
  </div>
</div>`);
  } else if (mode === 'print') {
    body.push(`<main id="main" class="print-page">${flashHtml(flash)}${content}</main>`);
  } else {
    const cls = mode === 'participant' ? 'participant-page' : 'public-page';
    body.push(`<header class="public-header"><a class="brand" href="/"><span class="brand-mark" aria-hidden="true">ر</span><span><b>روان‌سنج</b><small>${esc(centerName || 'سامانه‌ی آزمون‌های روان‌شناسی')}</small></span></a></header>
<main id="main" class="${cls}${bodyClass ? ` ${esc(bodyClass)}` : ''}" tabindex="-1">
  ${header}
  ${flashHtml(flash)}
  ${content}
</main>
<footer class="footer">روان‌سنج · اطلاعات شما محرمانه نگه‌داری می‌شود و این ابزار تشخیص قطعی نمی‌دهد.</footer>`);
  }
  return `${head(title)}
<body class="mode-${esc(mode)}">
<a class="skip-link" href="#main">رفتن به محتوای اصلی</a>
${body.join('\n')}
<script src="/static/js/app.js" defer></script>
</body>
</html>`;
}

module.exports = { layout, ROLE_LABEL };
