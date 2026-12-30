'use strict';
/** صفحات مرکز: داشبورد، دعوت و QR، مراجعین و پرونده‌ها، کاربران، فعالیت، حساب کاربری */
const { esc, csrfField, fmtDate, fmtDateTime, fmtNumber, badge, empty, meter, statCard } = require('./html');
const { CATALOG } = require('../services/assessments');
const { ROLE_LABEL } = require('./layout');

const STATUS_TONE = { completed: 'success', in_progress: 'warning', expired: 'neutral' };
const STATUS_LABEL = { completed: 'تکمیل شده', in_progress: 'در حال انجام', expired: 'منقضی' };
const INVITE_TONE = { active: 'teal', used: 'success', expired: 'neutral', revoked: 'danger' };

function dashboardPage({ center, usage, limit, recent, role, canReport }) {
  const pct = Math.min(100, Math.round((usage.participants / (limit || 1)) * 100));
  const canInvite = ['manager', 'secretary'].includes(role);
  const rows = recent.map((a) => `<tr>
    <td>${canReport ? `<a href="/center/clients/${esc(a.participant_id)}">${esc(a.full_name)}</a>` : esc(a.full_name)}</td>
    <td>${esc(CATALOG[a.assessment_code] ? CATALOG[a.assessment_code].title : a.assessment_code)}</td>
    <td>${badge(STATUS_LABEL[a.status] || a.status, STATUS_TONE[a.status] || 'neutral')}</td>
    <td>${esc(fmtDateTime(a.started_at))}</td>
    <td>${canReport && a.status === 'completed' ? `<a class="btn btn-small btn-ghost" href="/center/reports/${esc(a.id)}">گزارش</a>` : ''}</td>
  </tr>`).join('');
  return `<div class="page-head">
  <div><h1>${esc(center.name)}</h1><p class="muted">بسته: ${esc(center.package_name)} · ${esc(ROLE_LABEL[role] || '')}</p></div>
  ${canInvite ? '<a class="btn btn-primary" href="/center/invites">ساخت QR آزمون</a>' : ''}
</div>
${center.status !== 'active' ? '<div class="alert alert-danger" role="alert">مرکز شما در حالت تعلیق است. ساخت دعوت و ثبت‌نام جدید غیرفعال است.</div>' : ''}
<div class="stats">
  ${statCard('مراجعین ثبت‌شده', fmtNumber(usage.participants), `از ${fmtNumber(limit)} مراجع مجاز`)}
  ${statCard('دعوت‌های باز', fmtNumber(usage.openInvites), 'QR فعال و منتظر ثبت‌نام', 'amber')}
  ${statCard('آزمون‌های تکمیل‌شده', fmtNumber(recent.filter((a) => a.status === 'completed').length), 'در ۵۰ مورد اخیر', 'indigo')}
</div>
<section class="card">
  <h2>ظرفیت بسته</h2>
  ${meter(pct, 'ظرفیت')}
  <p class="muted small">${fmtNumber(pct)}٪ از ظرفیت استفاده شده است. هر QR فعال یک جای خالی را رزرو می‌کند.</p>
</section>
<section class="card">
  <div class="card-head"><h2>آخرین آزمون‌ها</h2></div>
  ${recent.length ? `<div class="table-wrap"><table class="table"><thead><tr><th>مراجع</th><th>آزمون</th><th>وضعیت</th><th>شروع</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>` : empty('هنوز آزمونی شروع نشده است. از بخش «دعوت و QR» شروع کنید.')}
</section>`;
}

function invitesPage({ csrf, invites, assessments, canCreate, justCreated, centerActive }) {
  const options = assessments.map((a) => `<option value="${esc(a.code)}">${esc(a.title)}</option>`).join('');
  const rows = invites.map((i) => `<tr>
    <td>${esc(fmtDateTime(i.created_at))}</td>
    <td>${esc(CATALOG[i.assessment_code] ? CATALOG[i.assessment_code].title : i.assessment_code)}</td>
    <td>${badge(i.statusLabel, INVITE_TONE[i.status] || 'neutral')}${i.participant_name ? `<div class="small muted">${esc(i.participant_name)}</div>` : ''}</td>
    <td>${esc(fmtDateTime(i.expires_at))}</td>
    <td class="actions">
      ${i.status === 'active' ? `<a class="btn btn-small btn-ghost" href="/center/invites/${esc(i.id)}/qr">نمایش QR</a>
      <form method="post" action="/center/invites/${esc(i.id)}/revoke" class="inline-form" data-confirm="این QR لغو شود؟">${csrfField(csrf)}<button class="btn btn-small btn-danger-ghost" type="submit">لغو</button></form>` : ''}
    </td>
  </tr>`).join('');
  const created = justCreated ? `<section class="card success-card">
    <h2>دعوت ساخته شد</h2>
    <p>QR را نشان مراجع دهید یا صفحه‌ی چاپی آن را باز کنید. این لینک یک‌بار مصرف است و ۲۴ ساعت اعتبار دارد.</p>
    <a class="btn btn-primary" href="/center/invites/${esc(justCreated.id)}/qr">نمایش QR برای چاپ</a>
  </section>` : '';
  return `<div class="page-head"><div><h1>دعوت و QR آزمون</h1><p class="muted">منشی برای هر مراجع یک QR تازه می‌سازد. مراجع با اسکن آن ثبت‌نام می‌کند و آزمون را شروع می‌کند.</p></div></div>
${created}
<div class="two-col">
  <section class="card">
    <h2>ساخت QR جدید</h2>
    ${canCreate && centerActive ? `<form method="post" action="/center/invites" class="stack">
      ${csrfField(csrf)}
      <label class="field"><span>آزمون</span><select name="assessmentCode" required>${options}</select></label>
      <button class="btn btn-primary btn-block" type="submit">ساخت QR</button>
    </form>` : '<p class="muted">امکان ساخت دعوت برای شما یا مرکز فعلاً فعال نیست.</p>'}
    <div class="callout">
      <b>نکته‌ی امنیتی:</b> QR را روی صفحه‌ای که مراجع دیگر می‌بیند باز نگه ندارید. بعد از استفاده، خودبه‌خود باطل می‌شود.
    </div>
  </section>
  <section class="card">
    <h2>راهنمای منشی</h2>
    <ol class="steps-list">
      <li>آزمون را انتخاب و QR بسازید.</li>
      <li>صفحه‌ی QR را به مراجع نشان دهید.</li>
      <li>مراجع پس از اسکن، ثبت‌نام می‌کند و دستورالعمل را می‌خواند.</li>
      <li>پس از پایان آزمون، گزارش در پرونده‌ی مراجع نمایش داده می‌شود.</li>
    </ol>
  </section>
</div>
<section class="card">
  <h2>فهرست دعوت‌ها</h2>
  ${invites.length ? `<div class="table-wrap"><table class="table"><thead><tr><th>ساخت</th><th>آزمون</th><th>وضعیت</th><th>انقضا</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>` : empty('هنوز دعوتی ساخته نشده است.')}
</section>`;
}

function qrPrintPage({ center, testTitle, qrDataUrl, url, expiresAt }) {
  return `<article class="qr-sheet">
  <header class="qr-head">
    <p class="eyebrow">${esc(center)}</p>
    <h1>${esc(testTitle)}</h1>
  </header>
  <img class="qr-img" src="${esc(qrDataUrl)}" alt="کد QR برای شروع آزمون">
  <ol class="qr-steps">
    <li>دوربین گوشی را روی کد QR بگیرید.</li>
    <li>ثبت‌نام کنید و دستورالعمل را بخوانید.</li>
    <li>آزمون را با آرامش و بدون عجله انجام دهید.</li>
  </ol>
  <p class="qr-link" dir="ltr">${esc(url)}</p>
  <p class="muted small">اعتبار تا: ${esc(fmtDateTime(expiresAt))} · یک‌بار مصرف</p>
  <div class="no-print qr-actions">
    <button class="btn btn-primary" type="button" data-print>چاپ</button>
    <a class="btn btn-ghost" href="/center/invites">بازگشت</a>
  </div>
</article>`;
}

function clientsPage({ rows, q, total, page, pages, canReport, role }) {
  const body = rows.map((r) => `<tr>
    <td><a href="/center/clients/${esc(r.id)}"><b>${esc(r.full_name)}</b></a></td>
    <td class="num">${fmtNumber(r.age)}</td>
    <td>${esc(fmtDate(r.created_at))}</td>
    <td>${r.last_status ? badge(STATUS_LABEL[r.last_status] || r.last_status, STATUS_TONE[r.last_status] || 'neutral') : '—'}</td>
  </tr>`).join('');
  return `<div class="page-head"><div><h1>مراجعین</h1><p class="muted">پرونده‌ی تمام مراجعین این مرکز. فقط کاربران همین مرکز دسترسی دارند.</p></div></div>
<section class="card">
  <form method="get" action="/center/clients" class="search-row" role="search">
    <input name="q" type="search" value="${esc(q)}" placeholder="جستجوی نام مراجع" maxlength="100" aria-label="جستجو">
    <button class="btn btn-ghost" type="submit">جستجو</button>
  </form>
  <p class="muted small">${fmtNumber(total)} مراجع${q ? ` برای «${esc(q)}»` : ''}</p>
  ${rows.length ? `<div class="table-wrap"><table class="table"><thead><tr><th>نام</th><th class="num">سن</th><th>ثبت‌نام</th><th>آخرین آزمون</th></tr></thead><tbody>${body}</tbody></table></div>` : empty('مراجعی پیدا نشد.')}
  ${pages > 1 ? `<nav class="pager" aria-label="صفحه‌بندی">${page > 1 ? `<a class="btn btn-ghost btn-small" href="/center/clients?page=${page - 1}&q=${encodeURIComponent(q)}">قبلی</a>` : ''}<span class="muted">صفحه ${fmtNumber(page)} از ${fmtNumber(pages)}</span>${page < pages ? `<a class="btn btn-ghost btn-small" href="/center/clients?page=${page + 1}&q=${encodeURIComponent(q)}">بعدی</a>` : ''}</nav>` : ''}
</section>`;
}

function clientDetailPage({ participant, attempts, canReport, canDelete, csrf }) {
  const rows = attempts.map((a) => `<tr>
    <td>${esc(CATALOG[a.assessment_code] ? CATALOG[a.assessment_code].title : a.assessment_code)}</td>
    <td>${badge(STATUS_LABEL[a.status] || a.status, STATUS_TONE[a.status] || 'neutral')}</td>
    <td>${esc(fmtDateTime(a.started_at))}</td>
    <td>${esc(fmtDateTime(a.finished_at))}</td>
    <td>${canReport && a.status === 'completed' ? `<a class="btn btn-small btn-primary" href="/center/reports/${esc(a.id)}">گزارش</a>` : ''}</td>
  </tr>`).join('');
  return `<div class="page-head"><div><p class="eyebrow"><a href="/center/clients">مراجعین</a> / پرونده</p><h1>${esc(participant.full_name)}</h1>
  <p class="muted">ثبت‌نام: ${esc(fmtDateTime(participant.created_at))} · رضایت ثبت‌شده: ${esc(fmtDateTime(participant.consent_at))}</p></div></div>
<div class="two-col">
  <section class="card">
    <h2>اطلاعات</h2>
    <dl class="meta vertical">
      <div><dt>سن</dt><dd>${fmtNumber(participant.age)}</dd></div>
      ${canReport ? `<div><dt>تماس</dt><dd dir="ltr">${esc(participant.phone || '—')}</dd></div><div><dt>ایمیل</dt><dd dir="ltr">${esc(participant.email || '—')}</dd></div>` : ''}
    </dl>
  </section>
  ${canDelete ? `<section class="card danger-zone">
    <h2>حذف پرونده</h2>
    <p class="small">با حذف، همه‌ی آزمون‌ها، پاسخ‌ها و گزارش این مراجع برای همیشه پاک می‌شود. این کار برگشت‌پذیر نیست.</p>
    <form method="post" action="/center/clients/${esc(participant.id)}/delete" data-confirm="پرونده‌ی این مراجع برای همیشه حذف شود؟">${csrfField(csrf)}<button class="btn btn-danger" type="submit">حذف دائمی پرونده</button></form>
  </section>` : ''}
</div>
<section class="card">
  <h2>آزمون‌ها</h2>
  ${attempts.length ? `<div class="table-wrap"><table class="table"><thead><tr><th>آزمون</th><th>وضعیت</th><th>شروع</th><th>پایان</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>` : empty('هنوز آزمونی برای این مراجع ثبت نشده است.')}
</section>`;
}

function staffPage({ users, csrf, roles, ROLE }) {
  const rows = users.map((u) => `<tr>
    <td><b>${esc(u.full_name)}</b><div class="small muted" dir="ltr">${esc(u.email)}</div></td>
    <td>${esc(ROLE[u.role] || u.role)}</td>
    <td>${u.is_active ? badge('فعال', 'success') : badge('غیرفعال', 'danger')}</td>
    <td>${esc(fmtDateTime(u.last_login_at))}</td>
    <td class="actions">
      <form method="post" action="/center/staff/${esc(u.id)}/toggle" class="inline-form">${csrfField(csrf)}<button class="btn btn-small btn-ghost" type="submit">${u.is_active ? 'غیرفعال‌سازی' : 'فعال‌سازی'}</button></form>
      <details class="edit"><summary class="btn btn-small btn-ghost">تغییر رمز</summary>
        <form method="post" action="/center/staff/${esc(u.id)}/password" class="stack small-form">${csrfField(csrf)}
          <input name="password" type="password" minlength="10" required placeholder="رمز جدید" dir="ltr" autocomplete="new-password">
          <button class="btn btn-small btn-primary" type="submit">ذخیره</button>
        </form></details>
    </td>
  </tr>`).join('');
  const roleOptions = roles.map((r) => `<option value="${esc(r)}">${esc(ROLE[r])}</option>`).join('');
  return `<div class="page-head"><div><h1>کاربران مرکز</h1><p class="muted">نقش‌ها: <b>منشی</b> فقط دعوت و فهرست مراجعین را می‌بیند؛ <b>متخصص</b> گزارش‌ها را هم می‌بیند؛ <b>مدیر مرکز</b> همه‌ی امکانات را دارد.</p></div></div>
<div class="two-col">
  <section class="card"><h2>افزودن کاربر</h2>
    <form method="post" action="/center/staff" class="stack">${csrfField(csrf)}
      <label class="field"><span>نام و نام خانوادگی</span><input name="fullName" required maxlength="160"></label>
      <label class="field"><span>ایمیل</span><input name="email" type="email" required dir="ltr" maxlength="190"></label>
      <label class="field"><span>نقش</span><select name="role">${roleOptions}</select></label>
      <label class="field"><span>رمز اولیه (حداقل ۱۰ نویسه)</span><input name="password" type="password" required minlength="10" dir="ltr" autocomplete="new-password"></label>
      <button class="btn btn-primary" type="submit">ایجاد کاربر</button>
    </form>
  </section>
  <section class="card"><h2>کاربران</h2>
    <div class="table-wrap"><table class="table"><thead><tr><th>کاربر</th><th>نقش</th><th>وضعیت</th><th>آخرین ورود</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>
  </section>
</div>`;
}

function accountPage({ csrf, user }) {
  return `<div class="page-head"><div><h1>حساب کاربری</h1><p class="muted">${esc(user.full_name)} · <span dir="ltr">${esc(user.email)}</span></p></div></div>
<section class="card narrow">
  <h2>تغییر رمز عبور</h2>
  <form method="post" action="/account/password" class="stack">${csrfField(csrf)}
    <label class="field"><span>رمز فعلی</span><input name="current" type="password" required dir="ltr" autocomplete="current-password"></label>
    <label class="field"><span>رمز جدید (حداقل ۱۰ نویسه)</span><input name="next" type="password" required minlength="10" dir="ltr" autocomplete="new-password"></label>
    <button class="btn btn-primary" type="submit">ذخیره رمز جدید</button>
  </form>
</section>`;
}

function centerActivityPage({ rows }) {
  return `<div class="page-head"><div><h1>فعالیت‌های مرکز</h1><p class="muted">ثبت ورود، ساخت دعوت، ثبت‌نام، پایان آزمون و مشاهده‌ی گزارش‌ها.</p></div></div>
<section class="card">${rows.length ? `<ul class="timeline">${rows.map((a) => `<li><b>${esc(a.action)}</b> <span class="muted small">${esc(fmtDateTime(a.created_at))} · ${esc(a.actor || 'مراجع/سامانه')}</span><div class="small">${esc(a.detail || '')}</div></li>`).join('')}</ul>` : empty('فعالیتی ثبت نشده است.')}</section>`;
}

module.exports = {
  dashboardPage,
  invitesPage,
  qrPrintPage,
  clientsPage,
  clientDetailPage,
  staffPage,
  accountPage,
  centerActivityPage,
  STATUS_LABEL,
};
