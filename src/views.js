'use strict';

/*
 * Server-rendered HTML helpers. All dynamic values pass through esc(); pages never
 * build markup from raw request data. The app ships no inline scripts (CSP script-src 'self').
 */

const { ROLE_LABELS } = require('../lib/validation');

const esc = (value = '') =>
  String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const ICONS = {
  home: '<path d="M3 11.5 12 4l9 7.5"/><path d="M5 10.5V20h14v-9.5"/>',
  building: '<path d="M4 21V5l8-2v18"/><path d="M12 9h8v12"/><path d="M8 8h1M8 12h1M8 16h1M16 13h1M16 17h1"/>',
  users: '<circle cx="9" cy="8" r="4"/><path d="M2 21v-1a6 6 0 0 1 6-6h2a6 6 0 0 1 6 6v1"/><path d="M16 4a4 4 0 0 1 0 8M22 21v-1a6 6 0 0 0-4-5.6"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  link: '<path d="M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1"/><path d="M14 11a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1"/>',
  chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  team: '<circle cx="12" cy="8" r="3.5"/><path d="M5 20a7 7 0 0 1 14 0"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M17 6l3 3"/>',
  logout: '<path d="M15 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4"/><path d="M10 17l-5-5 5-5M5 12h11"/>',
  shield: '<path d="M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6z"/><path d="M9 12l2 2 4-4"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
};

function icon(name, cls = 'icon') {
  return `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`;
}

function csrfField(csrf) {
  return `<input type="hidden" name="_csrf" value="${esc(csrf)}">`;
}

function flashes(list = []) {
  list = Array.isArray(list) ? list : [];
  return list.map(f => `<div class="alert alert-${esc(f.type)}" role="${f.type === 'error' ? 'alert' : 'status'}">${icon('info')}<span>${esc(f.text)}</span></div>`).join('');
}

function badge(label, tone = 'gray') {
  return `<span class="badge badge-${esc(tone)}">${esc(label)}</span>`;
}

function pageHeader({ eyebrow = '', title, subtitle = '', actions = '' }) {
  return `<header class="page-header">
    <div>${eyebrow ? `<div class="eyebrow">${esc(eyebrow)}</div>` : ''}<h1>${esc(title)}</h1>${subtitle ? `<p class="lead">${esc(subtitle)}</p>` : ''}</div>
    ${actions ? `<div class="page-actions">${actions}</div>` : ''}
  </header>`;
}

function statCard({ label, value, hint = '', tone = 'blue', iconName = 'folder' }) {
  return `<div class="stat stat-${tone}">
    <div class="stat-icon">${icon(iconName)}</div>
    <div><div class="stat-label">${esc(label)}</div><div class="stat-value">${value}</div>${hint ? `<div class="stat-hint">${esc(hint)}</div>` : ''}</div>
  </div>`;
}

function progressBar(percent, label = '') {
  const p = Math.max(0, Math.min(100, Math.round(percent)));
  return `<div class="progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${p}" aria-label="${esc(label || 'پیشرفت')}"><span style="width:${p}%"></span></div>`;
}

function emptyState(text) {
  return `<div class="empty-state">${icon('info')}<p>${esc(text)}</p></div>`;
}

/** Simple table. headers: string[]; rows: string[] of pre-escaped <td> HTML. */
function dataTable(headers, rows, emptyText = 'موردی برای نمایش وجود ندارد.') {
  const head = headers.map(h => `<th scope="col">${esc(h)}</th>`).join('');
  const body = rows.length
    ? rows.map(r => `<tr>${r}</tr>`).join('')
    : `<tr><td colspan="${headers.length}" class="empty-cell">${esc(emptyText)}</td></tr>`;
  return `<div class="table-wrap"><table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
}

/** Form field. type: text|email|password|number|date|tel|select|checkbox|textarea */
function field({ name, label, type = 'text', value = '', required = false, hint = '', options = [], min, max, maxlength, autocomplete, placeholder, dir }) {
  const req = required ? ' required' : '';
  const attrs = [
    `name="${esc(name)}"`,
    min !== undefined ? `min="${esc(min)}"` : '',
    max !== undefined ? `max="${esc(max)}"` : '',
    maxlength ? `maxlength="${esc(maxlength)}"` : '',
    autocomplete ? `autocomplete="${esc(autocomplete)}"` : '',
    placeholder ? `placeholder="${esc(placeholder)}"` : '',
    dir ? `dir="${esc(dir)}"` : '',
  ].filter(Boolean).join(' ');
  const hintHtml = hint ? `<small class="hint">${esc(hint)}</small>` : '';
  if (type === 'select') {
    const opts = options.map(o => `<option value="${esc(o.value)}"${String(o.value) === String(value) ? ' selected' : ''}>${esc(o.label)}</option>`).join('');
    return `<label class="field"><span class="field-label">${esc(label)}${required ? ' <b class="req">*</b>' : ''}</span><select ${attrs}${req}>${opts}</select>${hintHtml}</label>`;
  }
  if (type === 'checkbox') {
    return `<label class="check"><input type="checkbox" name="${esc(name)}" value="1"${req}><span>${esc(label)}</span></label>${hint ? `<small class="hint check-hint">${esc(hint)}</small>` : ''}`;
  }
  return `<label class="field"><span class="field-label">${esc(label)}${required ? ' <b class="req">*</b>' : ''}</span><input type="${esc(type)}" value="${esc(value)}" ${attrs}${req}>${hintHtml}</label>`;
}

function button(label, { variant = 'primary', type = 'submit', extra = '' } = {}) {
  return `<button class="btn btn-${variant}" type="${type}" ${extra}>${label}</button>`;
}

function linkButton(href, label, variant = 'secondary') {
  return `<a class="btn btn-${variant}" href="${esc(href)}">${label}</a>`;
}

/** Form that posts with CSRF token. confirmText adds a native confirm() via app.js. */
function postForm(action, body, { csrf, confirmText = '', className = 'inline-form' } = {}) {
  const confirmAttr = confirmText ? ` data-confirm="${esc(confirmText)}"` : '';
  return `<form method="post" action="${esc(action)}" class="${esc(className)}"${confirmAttr}>${csrfField(csrf)}${body}</form>`;
}

function navItems(user) {
  const items = [{ href: '/', label: 'نمای کلی', icon: 'home' }];
  if (user.role === 'superadmin') {
    items.push({ href: '/centers', label: 'مراکز و بسته‌ها', icon: 'building' });
  } else {
    items.push({ href: '/clients', label: 'مراجعان', icon: 'folder' });
    items.push({ href: '/invitations', label: 'دعوت‌های آزمون', icon: 'link' });
    if (['admin', 'psychologist'].includes(user.role)) items.push({ href: '/reports', label: 'گزارش‌ها', icon: 'chart' });
    if (user.role === 'admin') items.push({ href: '/team', label: 'کاربران مرکز', icon: 'team' });
  }
  items.push({ href: '/account', label: 'حساب کاربری', icon: 'key' });
  return items;
}

/** Layout for signed-in staff pages. */
function appLayout({ title, user, csrf, body, flash = [], path = '/' }) {
  flash = flash || [];
  const nav = navItems(user).map(item => {
    const active = item.href === path || (item.href !== '/' && path.startsWith(item.href));
    return `<a class="nav-link${active ? ' active' : ''}" href="${esc(item.href)}"${active ? ' aria-current="page"' : ''}>${icon(item.icon)}<span>${esc(item.label)}</span></a>`;
  }).join('');
  const centerName = user.role === 'superadmin' ? 'مدیریت سامانه' : (user.tenant_name || '—');
  return `<!doctype html>
<html lang="fa" dir="rtl">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex, nofollow">
  <title>${esc(title)} · روان‌سنج</title>
  <link rel="stylesheet" href="/assets/app.css">
  <script src="/assets/app.js" defer></script>
</head>
<body class="app-body">
  <a class="skip-link" href="#main">رفتن به محتوا</a>
  <div class="app-shell">
    <aside class="sidebar">
      <a class="brand" href="/"><span class="brand-mark">ر</span><span class="brand-text"><strong>روان‌سنج</strong><small>سامانه ارزیابی روان‌شناختی</small></span></a>
      <nav class="nav" aria-label="منوی اصلی">${nav}</nav>
      <div class="sidebar-footer">
        <div class="center-chip"><span class="dot"></span><span>${esc(centerName)}</span></div>
        <form method="post" action="/logout">${csrfField(csrf)}<button class="btn btn-ghost btn-block" type="submit">${icon('logout')}<span>خروج</span></button></form>
      </div>
    </aside>
    <div class="workspace">
      <header class="topbar">
        <div class="topbar-title">${esc(ROLE_LABELS[user.role] || '')}</div>
        <div class="topbar-user"><span class="avatar" aria-hidden="true">${esc((user.name || '؟').trim().charAt(0))}</span><span>${esc(user.name)}</span></div>
      </header>
      <main id="main" class="content">
        ${flashes(flash)}
        ${body}
      </main>
      <footer class="app-footer">اطلاعات مراجعان محرمانه است. این سامانه ابزار پژوهشی/پایلوتی است و جایگزین قضاوت بالینی نیست.</footer>
    </div>
  </div>
</body>
</html>`;
}

/** Layout for public, unauthenticated pages (install, login, client test). */
function publicLayout({ title, body, flash = [], variant = 'auth', csrf = '' }) {
  flash = flash || [];
  return `<!doctype html>
<html lang="fa" dir="rtl">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex, nofollow">
  <title>${esc(title)} · روان‌سنج</title>
  <link rel="stylesheet" href="/assets/app.css">
  <script src="/assets/app.js" defer></script>
</head>
<body class="public-body public-${esc(variant)}">
  <a class="skip-link" href="#main">رفتن به محتوا</a>
  <header class="public-header">
    <a class="brand" href="/"><span class="brand-mark">ر</span><span class="brand-text"><strong>روان‌سنج</strong><small>سامانه ارزیابی روان‌شناختی</small></span></a>
  </header>
  <main id="main" class="public-main">
    ${flashes(flash)}
    ${body}
  </main>
  <footer class="public-footer">IPIP-NEO-300 با ترجمهٔ کاری فارسی؛ فقط برای پایلوت. این ابزار تشخیص نمی‌دهد.</footer>
</body>
</html>`;
}

module.exports = {
  esc,
  icon,
  csrfField,
  flashes,
  badge,
  pageHeader,
  statCard,
  progressBar,
  emptyState,
  dataTable,
  field,
  button,
  linkButton,
  postForm,
  appLayout,
  publicLayout,
};
