'use strict';
/** صفحات مدیر سامانه: داشبورد، مراکز، بسته‌ها، فعالیت‌ها. مدیر سامانه به پرونده‌ی بالینی مراجعین دسترسی ندارد. */
const { esc, csrfField, fmtDate, fmtDateTime, fmtNumber, badge, empty, meter, statCard } = require('./html');
const { CATALOG } = require('../services/assessments');

function usageCell(c) {
  const used = Number(c.participants);
  const max = Number(c.max_participants) || 1;
  const pct = Math.min(100, Math.round((used / max) * 100));
  return `<div class="usage"><div>${fmtNumber(used)} از ${fmtNumber(c.max_participants)} مراجع</div>${meter(pct, 'میزان استفاده')}</div>`;
}

function dashboardPage({ centers, stats, csrf, packages, auditRows }) {
  const rows = centers.map((c) => `<tr>
    <td><a href="/admin/centers/${esc(c.id)}"><b>${esc(c.name)}</b></a><div class="muted small">ایجاد: ${esc(fmtDate(c.created_at))}</div></td>
    <td>${esc(c.package_name)}</td>
    <td>${usageCell(c)}</td>
    <td>${fmtNumber(c.open_invites)}</td>
    <td>${c.status === 'active' ? badge('فعال', 'success') : badge('تعلیق', 'danger')}</td>
    <td><a class="btn btn-small btn-ghost" href="/admin/centers/${esc(c.id)}">مدیریت</a></td>
  </tr>`).join('');

  const pkgOptions = packages.filter((p) => p.is_active).map((p) => `<option value="${esc(p.id)}">${esc(p.name)} (${fmtNumber(p.max_participants)} مراجع)</option>`).join('');

  return `<div class="page-head">
  <div><h1>داشبورد مدیر سامانه</h1><p class="muted">مدیریت مراکز، بسته‌ها و دسترسی‌ها. داده‌ی بالینی مراجعین در این بخش نمایش داده نمی‌شود.</p></div>
</div>
<div class="stats">
  ${statCard('مراکز فعال', fmtNumber(stats.activeCenters), `از ${fmtNumber(stats.centers)} مرکز`)}
  ${statCard('کل مراجعین ثبت‌شده', fmtNumber(stats.participants), 'در همه‌ی مراکز')}
  ${statCard('آزمون‌های کامل‌شده', fmtNumber(stats.completed), 'در همه‌ی مراکز', 'indigo')}
  ${statCard('دعوت‌های باز', fmtNumber(stats.openInvites), 'QR فعال', 'amber')}
</div>

<div class="two-col">
  <section class="card">
    <div class="card-head"><h2>افزودن مرکز جدید</h2></div>
    ${pkgOptions ? `<form method="post" action="/admin/centers" class="stack">
      ${csrfField(csrf)}
      <label class="field"><span>نام مرکز *</span><input name="name" required maxlength="190"></label>
      <label class="field"><span>بسته‌ی فروش *</span><select name="packageId" required>${pkgOptions}</select></label>
      <div class="grid-2">
        <label class="field"><span>نام مدیر مرکز *</span><input name="managerName" required maxlength="160"></label>
        <label class="field"><span>ایمیل مدیر *</span><input name="managerEmail" type="email" required dir="ltr" maxlength="190"></label>
      </div>
      <label class="field"><span>رمز اولیه‌ی مدیر * (حداقل ۱۰ نویسه)</span><input name="managerPassword" type="password" required minlength="10" dir="ltr" autocomplete="new-password"><small>این رمز را هنگام تحویل مرکز به‌صورت امن منتقل کنید؛ مدیر مرکز می‌تواند بعداً آن را تغییر دهد.</small></label>
      <button class="btn btn-primary" type="submit">ایجاد مرکز</button>
    </form>` : empty('ابتدا حداقل یک بسته‌ی فعال تعریف کنید.')}
  </section>

  <section class="card">
    <div class="card-head"><h2>آخرین فعالیت‌های سامانه</h2></div>
    ${auditRows.length ? `<ul class="timeline">${auditRows.slice(0, 12).map((a) => `<li><b>${esc(a.action)}</b> <span class="muted small">${esc(fmtDateTime(a.created_at))}</span><div class="small">${esc(a.detail || '')}</div></li>`).join('')}</ul>` : empty('هنوز فعالیتی ثبت نشده است.')}
    <a class="btn btn-ghost btn-small" href="/admin/activity">همه‌ی فعالیت‌ها</a>
  </section>
</div>

<section class="card">
  <div class="card-head"><h2>مراکز</h2></div>
  ${centers.length ? `<div class="table-wrap"><table class="table">
    <thead><tr><th>مرکز</th><th>بسته</th><th>میزان استفاده</th><th>دعوت باز</th><th>وضعیت</th><th></th></tr></thead>
    <tbody>${rows}</tbody></table></div>` : empty('هنوز مرکزی ثبت نشده است.')}
</section>`;
}

function centerDetailPage({ center, usage, packages, users, auditRows, csrf }) {
  const pkgOptions = packages.map((p) => `<option value="${esc(p.id)}"${Number(p.id) === Number(center.package_id) ? ' selected' : ''}>${esc(p.name)}${p.is_active ? '' : ' (غیرفعال)'}</option>`).join('');
  return `<div class="page-head">
  <div><p class="eyebrow"><a href="/admin">داشبورد</a> / مرکز</p><h1>${esc(center.name)}</h1>
  <p class="muted">بسته: ${esc(center.package_name)} · ظرفیت: ${fmtNumber(center.max_participants)} مراجع · ثبت: ${esc(fmtDate(center.created_at))}</p></div>
  <div>${center.status === 'active' ? badge('فعال', 'success') : badge('تعلیق', 'danger')}</div>
</div>
<div class="stats">
  ${statCard('مراجعین ثبت‌شده', fmtNumber(usage.participants), `از ${fmtNumber(center.max_participants)}`)}
  ${statCard('دعوت‌های باز', fmtNumber(usage.openInvites), 'جای رزروشده')}
  ${statCard('کاربران مرکز', fmtNumber(users.length), '')}
</div>
<div class="two-col">
  <section class="card">
    <h2>بسته و وضعیت</h2>
    <form method="post" action="/admin/centers/${esc(center.id)}" class="stack">
      ${csrfField(csrf)}
      <label class="field"><span>بسته</span><select name="packageId">${pkgOptions}</select><small>کاهش سقف، مراجعین قبلی را حذف نمی‌کند؛ فقط ثبت‌نام جدید را محدود می‌کند.</small></label>
      <label class="field"><span>وضعیت</span><select name="status">
        <option value="active"${center.status === 'active' ? ' selected' : ''}>فعال</option>
        <option value="suspended"${center.status === 'suspended' ? ' selected' : ''}>تعلیق (بدون دسترسی جدید)</option>
      </select></label>
      <button class="btn btn-primary" type="submit">ذخیره</button>
    </form>
    <p class="muted small">آزمون‌های مجاز این بسته: ${esc(Object.keys(CATALOG).filter((c) => String(center.assessments || '').includes(c)).map((c) => CATALOG[c].title).join('، ') || '—')}</p>
  </section>

  <section class="card">
    <h2>کاربران مرکز</h2>
    ${users.length ? `<ul class="list">${users.map((u) => `<li><b>${esc(u.full_name)}</b> <span class="muted small" dir="ltr">${esc(u.email)}</span>${u.is_active ? '' : ' ' + badge('غیرفعال', 'danger')}</li>`).join('')}</ul>` : empty('کاربری ثبت نشده است.')}
    <h3 class="mt">بازنشانی رمز مدیر مرکز</h3>
    <form method="post" action="/admin/centers/${esc(center.id)}/reset-manager" class="stack" data-confirm="رمز مدیر این مرکز تغییر کند؟">
      ${csrfField(csrf)}
      <label class="field"><span>رمز جدید (حداقل ۱۰ نویسه)</span><input name="password" type="password" required minlength="10" dir="ltr" autocomplete="new-password"></label>
      <button class="btn btn-ghost" type="submit">تغییر رمز</button>
    </form>
  </section>
</div>

<section class="card">
  <h2>فعالیت‌های این مرکز</h2>
  ${auditRows.length ? `<ul class="timeline">${auditRows.map((a) => `<li><b>${esc(a.action)}</b> <span class="muted small">${esc(fmtDateTime(a.created_at))} · ${esc(a.actor || 'سامانه')}</span><div class="small">${esc(a.detail || '')}</div></li>`).join('')}</ul>` : empty('فعالیتی ثبت نشده است.')}
</section>`;
}

function packagesPage({ packages, csrf }) {
  const assessmentChecks = Object.values(CATALOG).map((a) => `<label class="check"><input type="checkbox" name="assessments" value="${esc(a.code)}" checked> ${esc(a.title)}</label>`).join('');
  const rows = packages.map((p) => `<tr>
    <td><b>${esc(p.name)}</b><div class="muted small">${fmtNumber(p.centers_count)} مرکز</div></td>
    <td class="num">${fmtNumber(p.max_participants)}</td>
    <td>${p.assessmentList.map((c) => esc(CATALOG[c] ? CATALOG[c].title : c)).join('، ')}</td>
    <td>${p.is_active ? badge('فعال', 'success') : badge('غیرفعال', 'neutral')}</td>
    <td>
      <details class="edit">
        <summary class="btn btn-small btn-ghost">ویرایش</summary>
        <form method="post" action="/admin/packages/${esc(p.id)}" class="stack small-form">
          ${csrfField(csrf)}
          <label class="field"><span>نام</span><input name="name" value="${esc(p.name)}" required maxlength="120"></label>
          <label class="field"><span>سقف مراجعین</span><input name="maxParticipants" type="number" min="1" max="1000000" value="${esc(p.max_participants)}" required></label>
          <fieldset class="group"><legend>آزمون‌های مجاز</legend>${Object.values(CATALOG).map((a) => `<label class="check"><input type="checkbox" name="assessments" value="${esc(a.code)}"${p.assessmentList.includes(a.code) ? ' checked' : ''}> ${esc(a.title)}</label>`).join('')}</fieldset>
          <label class="check"><input type="checkbox" name="isActive" value="1"${p.is_active ? ' checked' : ''}> بسته فعال باشد (برای مراکز جدید)</label>
          <button class="btn btn-primary btn-small" type="submit">ذخیره</button>
        </form>
      </details>
    </td>
  </tr>`).join('');
  return `<div class="page-head"><div><h1>بسته‌های فروش</h1><p class="muted">هر بسته سقف مراجعین و آزمون‌های مجاز را تعیین می‌کند. پرداخت در این نسخه پیاده‌سازی نشده است؛ فعال‌سازی بسته‌ها دستی است.</p></div></div>
<section class="card">
  <div class="table-wrap"><table class="table"><thead><tr><th>بسته</th><th class="num">سقف مراجع</th><th>آزمون‌ها</th><th>وضعیت</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>
</section>
<section class="card">
  <h2>افزودن بسته</h2>
  <form method="post" action="/admin/packages" class="stack">
    ${csrfField(csrf)}
    <div class="grid-2">
      <label class="field"><span>نام بسته *</span><input name="name" required maxlength="120"></label>
      <label class="field"><span>سقف مراجعین *</span><input name="maxParticipants" type="number" min="1" max="1000000" value="50" required></label>
    </div>
    <fieldset class="group"><legend>آزمون‌های مجاز</legend>${assessmentChecks}</fieldset>
    <label class="check"><input type="checkbox" name="isActive" value="1" checked> فعال باشد</label>
    <button class="btn btn-primary" type="submit">ثبت بسته</button>
  </form>
</section>`;
}

function activityPage({ rows }) {
  return `<div class="page-head"><div><h1>گزارش فعالیت‌های سامانه</h1><p class="muted">۲۰۰ رویداد آخر. این گزارش شامل پاسخ‌های آزمون نیست.</p></div></div>
<section class="card">${rows.length ? `<div class="table-wrap"><table class="table"><thead><tr><th>زمان</th><th>کنش</th><th>کاربر</th><th>مرکز</th><th>جزئیات</th></tr></thead><tbody>${rows.map((r) => `<tr><td>${esc(fmtDateTime(r.created_at))}</td><td>${esc(r.action)}</td><td>${esc(r.actor || 'سامانه')}</td><td>${esc(r.center_id || '—')}</td><td>${esc(r.detail || '')}</td></tr>`).join('')}</tbody></table></div>` : empty('فعالیتی ثبت نشده است.')}</section>`;
}

module.exports = { dashboardPage, centerDetailPage, packagesPage, activityPage };
