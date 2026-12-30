'use strict';
const { esc, fmtDate, fmtDateTime, fmtNumber, badge, meter } = require('./html');
const { DOMAIN_TEXT, bandKey, METHOD_POINTS, LIMITATIONS } = require('../assessment/texts');
const { DECISION_LABEL } = require('../assessment/score');

const VALIDITY_TONE = { valid: 'success', review: 'warning', low: 'danger' };

function scoreText(score) {
  return score === null || score === undefined ? '—' : `${fmtNumber(score)} از ۱۰۰`;
}

function domainCard(d) {
  const key = bandKey(d.band);
  const range = d.halfWidth === null ? '' : `±${fmtNumber(d.halfWidth)}`;
  const incomplete = !d.complete;
  return `<article class="domain-card">
  <header class="domain-head">
    <div>
      <h3>${esc(d.name)}</h3>
      <div class="muted small">${fmtNumber(d.n)} سؤال پاسخ داده شد · ${esc(DECISION_LABEL[d.decision] || '')}</div>
    </div>
    <div class="domain-score">
      <div class="big-number">${esc(scoreText(d.score))}</div>
      ${d.band ? badge(d.band, key === 'high' ? 'teal' : key === 'low' ? 'sky' : 'neutral') : ''}
    </div>
  </header>
  ${meter(d.score, `نمره‌ی ${d.name}`)}
  <p class="small muted">بازه‌ی اطمینان: ${range ? esc(range) + ' نمره' : '—'}${incomplete ? ' · این حوزه به دقت کامل نرسیده است.' : ''}</p>
  <p class="domain-text">${esc(d.band ? DOMAIN_TEXT[d.code][key] : 'داده‌ی کافی برای این حوزه ثبت نشده است.')}</p>
</article>`;
}

function facetTable(domains) {
  const rows = domains.flatMap((d) => d.facets.map((f) => `<tr>
    <td>${esc(d.name)}</td>
    <td>${esc(f.name)}</td>
    <td class="num">${fmtNumber(f.n)}</td>
    <td class="num">${f.score === null ? '—' : esc(fmtNumber(f.score))}</td>
    <td>${f.band ? esc(f.band) : '—'}</td>
  </tr>`)).join('');
  return `<div class="table-wrap"><table class="table">
    <thead><tr><th>حوزه</th><th>جنبه</th><th class="num">تعداد سؤال</th><th class="num">نمره (۰–۱۰۰)</th><th>سطح توصیفی</th></tr></thead>
    <tbody>${rows}</tbody></table></div>`;
}

function validityBlock(v) {
  const flags = v.flags.length
    ? `<ul class="flags">${v.flags.map((f) => `<li>${esc(f.text)}</li>`).join('')}</ul>`
    : '<p class="muted">هیچ نشانه‌ی ناهم‌خوانی ثبت نشد.</p>';
  const consistency = v.consistency.rate === null
    ? 'محاسبه نشد'
    : `${fmtNumber(v.consistency.consistent)} از ${fmtNumber(v.consistency.checked)} (${fmtNumber(v.consistency.rate * 100)}٪)`;
  const latency = v.medianLatencyMs === null ? '—' : `${fmtNumber(v.medianLatencyMs / 1000, 1)} ثانیه`;
  return `<section class="card validity validity-${esc(v.level)}">
  <div class="validity-head">
    <div><h2>اعتبار پاسخ‌ها</h2><p class="muted small">شاخص‌ها نشانه هستند، اثبات نیستند.</p></div>
    ${badge(v.levelLabel, VALIDITY_TONE[v.level] || 'neutral')}
  </div>
  <div class="kv-grid">
    <div><span>سؤال‌های کنترل توجه</span><b>${fmtNumber(v.attention.passed)} از ${fmtNumber(v.attention.total)} درست</b></div>
    <div><span>سازگاری جفت‌های سؤال</span><b>${esc(consistency)}</b></div>
    <div><span>طولانی‌ترین پاسخ یکسان</span><b>${fmtNumber(v.longestRun)}</b></div>
    <div><span>میانه‌ی زمان پاسخ</span><b>${esc(latency)}</b></div>
    <div><span>خروج از صفحه‌ی آزمون</span><b>${fmtNumber(v.integrityEvents)} بار</b></div>
  </div>
  ${flags}
</section>`;
}

/**
 * @param {object} p
 * @param {object} p.attempt    ردیف آزمون + مراجع
 * @param {object} p.result     خروجی scoreAttempt
 * @param {string} p.centerName
 */
function reportPage({ attempt, result, centerName, backHref, canSeePii = true }) {
  const incompleteNote = result.allDomainsComplete ? '' : `<div class="alert alert-warning" role="status">برخی حوزه‌ها به دقت هدف نرسیده‌اند. نتیجه‌ها را با احتیاط تفسیر کنید و در صورت نیاز آزمون را تکمیل کنید.</div>`;
  return `<div class="report">
  <div class="report-toolbar no-print">
    <a class="btn btn-ghost" href="${esc(backHref)}">بازگشت</a>
    <button class="btn btn-primary" type="button" data-print>چاپ / ذخیره PDF</button>
  </div>
  <section class="report-head card">
    <div>
      <p class="eyebrow">گزارش توصیفی آزمون</p>
      <h1>${esc(attempt.full_name)}</h1>
      <p class="muted">${esc(centerName)} · ${esc('فرم بلند شخصیت (نئو-سبک)')}</p>
    </div>
    <dl class="meta">
      <div><dt>سن</dt><dd>${fmtNumber(attempt.age)}</dd></div>
      ${canSeePii && attempt.phone ? `<div><dt>تماس</dt><dd dir="ltr">${esc(attempt.phone)}</dd></div>` : ''}
      <div><dt>شروع</dt><dd>${esc(fmtDateTime(attempt.started_at))}</dd></div>
      <div><dt>پایان</dt><dd>${esc(fmtDateTime(attempt.finished_at))}</dd></div>
      <div><dt>تعداد کل پاسخ‌ها</dt><dd>${fmtNumber(result.totalAnswers)}</dd></div>
    </dl>
  </section>

  <div class="alert alert-warning" role="note"><b>توجه:</b> این گزارش تشخیص روان‌شناختی یا درمانی نیست. نمره‌ها هنجار جمعیتی ندارند و فقط الگوی پاسخ‌های همین آزمون را توصیف می‌کنند.</div>
  ${incompleteNote}

  ${validityBlock(result.validity)}

  <section>
    <h2 class="section-title">نمای کلی پنج حوزه</h2>
    <div class="domain-grid">${result.domains.map(domainCard).join('')}</div>
  </section>

  <section>
    <h2 class="section-title">جنبه‌ها (سی جنبه)</h2>
    ${facetTable(result.domains)}
  </section>

  <section class="card method">
    <h2>روش آزمون</h2>
    <ul>${METHOD_POINTS.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>
  </section>

  <section class="card limits">
    <h2>محدودیت‌ها</h2>
    <ul>${LIMITATIONS.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>
  </section>
  <p class="muted small">تاریخ صدور: ${esc(fmtDate(new Date()))} · شناسه‌ی آزمون: ${esc(attempt.id)}</p>
</div>`;
}

module.exports = { reportPage };
