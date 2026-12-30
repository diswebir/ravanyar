'use strict';
/** صفحات عمومی: ورود، نصب، و مسیر مراجع (ثبت‌نام، دستورالعمل، آزمون، پایان) */
const { esc, csrfField, alert, fmtNumber } = require('./html');
const { ATTEMPT_TTL_MS } = require('../services/attempts');

const CHOICES = [
  { value: 1, label: 'کاملاً نادرست' },
  { value: 2, label: 'بیشتر نادرست' },
  { value: 3, label: 'نه درست نه نادرست' },
  { value: 4, label: 'بیشتر درست' },
  { value: 5, label: 'کاملاً درست' },
];

function loginPage({ csrf, errorText = '' }) {
  return `<section class="auth-card card">
  <h1>ورود به سامانه</h1>
  <p class="muted">با ایمیل و رمز عبوری که در اختیار شما گذاشته شده وارد شوید.</p>
  ${errorText ? alert(errorText, 'danger') : ''}
  <form method="post" action="/login" class="stack" autocomplete="on">
    ${csrfField(csrf)}
    <label class="field"><span>ایمیل</span><input name="email" type="email" required autocomplete="username" dir="ltr" maxlength="190"></label>
    <label class="field"><span>رمز عبور</span><input name="password" type="password" required autocomplete="current-password" maxlength="200" dir="ltr"></label>
    <button class="btn btn-primary btn-block" type="submit">ورود</button>
  </form>
</section>`;
}

function installGate(installedAt) {
  return `<section class="card narrow">
  <h1>سامانه از قبل نصب شده است</h1>
  <p>برای امنیت، نصب دوباره از این صفحه غیرفعال است.</p>
  <p class="muted">اگر می‌خواهید دوباره نصب کنید، فایل <code dir="ltr">storage/config.json</code> را از File Manager حذف کنید و سپس این صفحه را باز کنید.</p>
  <p><a class="btn btn-primary" href="/login">ورود به سامانه</a></p>
  ${installedAt ? `<p class="muted small">تاریخ نصب: ${esc(installedAt)}</p>` : ''}
</section>`;
}

function installWizard({ csrf, setupTokenHint, defaults = {}, errorText = '' }) {
  const v = (k) => esc(defaults[k] || '');
  return `<section class="card wizard">
  <div class="wizard-head">
    <h1>ویزارد نصب</h1>
    <p class="muted">این مرحله فقط یک‌بار انجام می‌شود. اطلاعات پایگاه‌داده را از بخش <b>MySQL Databases</b> کنترل‌پنل cPanel بردارید.</p>
  </div>
  ${errorText ? alert(errorText, 'danger') : ''}
  <form method="post" action="/install" class="stack" id="install-form">
    ${csrfField(csrf)}
    <fieldset class="group">
      <legend>۱. اتصال به MySQL</legend>
      <div class="grid-2">
        <label class="field"><span>میزبان پایگاه‌داده</span><input name="host" value="${v('host') || 'localhost'}" required dir="ltr"><small>معمولاً localhost</small></label>
        <label class="field"><span>درگاه</span><input name="port" value="${v('port') || '3306'}" dir="ltr" inputmode="numeric"></label>
        <label class="field"><span>نام پایگاه‌داده</span><input name="database" value="${v('database')}" required dir="ltr" pattern="[A-Za-z0-9_]{1,64}"><small>فقط حروف لاتین، عدد و _</small></label>
        <label class="field"><span>کاربر پایگاه‌داده</span><input name="user" value="${v('user')}" required dir="ltr"></label>
        <label class="field"><span>رمز پایگاه‌داده</span><input name="password" type="password" dir="ltr" autocomplete="off"></label>
      </div>
    </fieldset>
    <fieldset class="group">
      <legend>۲. مدیر اصلی سامانه</legend>
      <div class="grid-2">
        <label class="field"><span>نام و نام خانوادگی</span><input name="adminName" value="${v('adminName')}" required maxlength="160"></label>
        <label class="field"><span>ایمیل مدیر</span><input name="adminEmail" type="email" value="${v('adminEmail')}" required dir="ltr" maxlength="190"></label>
        <label class="field"><span>رمز مدیر (حداقل ۱۰ نویسه)</span><input name="adminPassword" type="password" required minlength="10" dir="ltr" autocomplete="new-password"></label>
      </div>
    </fieldset>
    <fieldset class="group">
      <legend>۳. تنظیمات عمومی</legend>
      <label class="field"><span>آدرس عمومی سایت (برای ساخت لینک و QR)</span><input name="publicUrl" value="${v('publicUrl')}" dir="ltr" placeholder="https://example.com"><small>اگر خالی بماند، آدرسی که الان در مرورگر دارید استفاده می‌شود. حتماً https باشد.</small></label>
      <label class="field"><span>کد راه‌اندازی (از فایل storage/setup-token.txt)</span><input name="setupToken" required dir="ltr" autocomplete="off" placeholder="XXXXXX-XXXXXX-XXXXXX"><small>${esc(setupTokenHint || 'این کد را در File Manager داخل پوشه‌ی storage پیدا می‌کنید.')}</small></label>
    </fieldset>
    <button class="btn btn-primary btn-block" type="submit" id="install-submit">اتصال به پایگاه‌داده و نصب</button>
  </form>
</section>`;
}

function installDone() {
  return `<section class="card narrow">
  <h1>نصب با موفقیت انجام شد ✓</h1>
  <p>پایگاه‌داده متصل شد، جدول‌ها ساخته شدند و بسته‌های پیش‌فرض ایجاد شدند.</p>
  <ul class="checklist">
    <li>فایل کد راه‌اندازی حذف شد.</li>
    <li>برای امنیت بیشتر، از این پس دسترسی به پوشه‌ی <code dir="ltr">storage</code> را ببندید.</li>
  </ul>
  <p><a class="btn btn-primary" href="/login">ورود به عنوان مدیر</a></p>
</section>`;
}

function invalidInvite(text) {
  return `<section class="card narrow center-text">
  <div class="big-icon" aria-hidden="true">⌛</div>
  <h1>این دعوت معتبر نیست</h1>
  <p>${esc(text || 'لینک یا QR این آزمون منقضی شده، استفاده شده یا لغو شده است.')}</p>
  <p class="muted">برای دریافت لینک تازه، لطفاً از منشی مرکز کمک بگیرید.</p>
</section>`;
}

function stepper(current) {
  const steps = ['ثبت‌نام', 'دستورالعمل', 'آزمون', 'پایان'];
  return `<ol class="stepper" aria-label="مراحل آزمون">${steps.map((s, i) => {
    const cls = i < current ? 'done' : i === current ? 'current' : '';
    return `<li class="${cls}"${i === current ? ' aria-current="step"' : ''}><span class="step-num">${i + 1}</span><span>${esc(s)}</span></li>`;
  }).join('')}</ol>`;
}

function registerPage({ csrf, invite, errorText = '', values = {} }) {
  return `<section class="card">
  <h1>ثبت‌نام پیش از آزمون</h1>
  <p class="muted">مرکز: <b>${esc(invite.center_name)}</b> · آزمون: <b>فرم بلند شخصیت (نئو-سبک)</b></p>
  ${errorText ? alert(errorText, 'danger') : ''}
  <form method="post" class="stack" autocomplete="off">
    ${csrfField(csrf)}
    <div class="grid-2">
      <label class="field"><span>نام و نام خانوادگی *</span><input name="fullName" required maxlength="160" value="${esc(values.fullName || '')}"></label>
      <label class="field"><span>سن *</span><input name="age" type="number" required min="12" max="100" inputmode="numeric" value="${esc(values.age || '')}"><small>این آزمون برای ۱۲ سال به بالا طراحی شده است.</small></label>
      <label class="field"><span>شماره تماس (اختیاری)</span><input name="phone" type="tel" dir="ltr" maxlength="40" value="${esc(values.phone || '')}"></label>
      <label class="field"><span>ایمیل (اختیاری)</span><input name="email" type="email" dir="ltr" maxlength="190" value="${esc(values.email || '')}"></label>
    </div>
    <div class="consents">
      <label class="check"><input type="checkbox" name="consentData" value="1" required> با ثبت پاسخ‌هایم در پرونده‌ی همین مرکز موافقم و می‌دانم فقط مرکز می‌تواند آن را ببیند.</label>
      <label class="check"><input type="checkbox" name="consentNotDiagnosis" value="1" required> می‌دانم این آزمون <b>تشخیص قطعی یا درمان نیست</b> و نتیجه را باید متخصص تفسیر کند.</label>
    </div>
    <button class="btn btn-primary btn-block" type="submit">ادامه و دیدن دستورالعمل</button>
  </form>
</section>`;
}

function instructionsPage({ csrf, attempt }) {
  return `<section class="card">
  <h1>قبل از شروع، این چند نکته را بخوانید</h1>
  <ul class="rules">
    <li><b>پاسخ درست یا غلط وجود ندارد.</b> اولین واکنشِ خودتان را انتخاب کنید؛ درباره‌ی «جواب مورد انتظار» فکر نکنید.</li>
    <li>هر جمله را درباره‌ی <b>حال‌وروز معمول خودتان</b> در چند ماه اخیر بسنجید.</li>
    <li>حدود <b>۱۵ تا ۲۵ دقیقه</b> زمان لازم است. تعداد سؤال‌ها به پاسخ‌های شما بستگی دارد و ممکن است متفاوت باشد.</li>
    <li>سؤال‌ها <b>یک‌به‌یک</b> نمایش داده می‌شوند و امکان برگشت به سؤال قبلی وجود ندارد.</li>
    <li>در طول آزمون <b>از این پنجره خارج نشوید</b>، کپی و برش نکنید و برنامه‌ی دیگری را باز نکنید. این رفتارها ثبت می‌شوند تا کیفیت نتیجه سنجیده شود.</li>
    <li>اگر اتصال قطع شد، همین صفحه را دوباره باز کنید؛ آزمون از همان سؤال ادامه می‌یابد.</li>
  </ul>
  <form method="post" action="/test/begin" class="stack">
    ${csrfField(csrf)}
    <label class="check"><input type="checkbox" name="ready" value="1" required> دستورالعمل‌ها را خواندم و آماده‌ام.</label>
    <button class="btn btn-primary btn-block btn-lg" type="submit">شروع آزمون</button>
  </form>
  <p class="muted small">هر آزمون حداکثر ${fmtNumber(ATTEMPT_TTL_MS / 3600000)} ساعت فعال می‌ماند.</p>
</section>`;
}

function testPage({ csrf, item, index, answeredCount, isAttention }) {
  const options = CHOICES.map((c) => `
    <button class="choice" type="submit" name="value" value="${c.value}" data-key="${c.value}">
      <span class="choice-key" aria-hidden="true">${c.value}</span>
      <span class="choice-label">${esc(c.label)}</span>
    </button>`).join('');
  return `<section class="test-card" data-test-page>
  <div class="test-meta">
    <span>سؤال ${fmtNumber(index)}</span>
    <span class="muted">پاسخ‌های ثبت‌شده: ${fmtNumber(answeredCount)}</span>
  </div>
  <p class="test-instruction">${isAttention ? 'برای ادامه، دستور زیر را دقیق اجرا کنید:' : 'این جمله درباره‌ی شما در روزهای اخیر چقدر درست است؟'}</p>
  <h1 class="statement">${esc(item.text)}</h1>
  <form method="post" action="/test/answer" class="choices" id="answer-form">
    ${csrfField(csrf)}
    <input type="hidden" name="itemId" value="${esc(item.id)}">
    <div class="choice-grid" role="group" aria-label="انتخاب پاسخ">${options}</div>
  </form>
  <p class="hint">می‌توانید با کلیدهای ۱ تا ۵ روی صفحه‌کلید هم پاسخ دهید.</p>
  <p id="integrity-note" class="alert alert-warning" role="status" hidden>لطفاً در طول آزمون از این پنجره خارج نشوید و از کپی، برش یا میان‌برهای کیبورد استفاده نکنید.</p>
</section>`;
}

function finishPage() {
  return `<section class="card narrow center-text">
  <div class="big-icon ok" aria-hidden="true">✓</div>
  <h1>پاسخ‌های شما ثبت شد</h1>
  <p>از همکاری‌تان سپاسگزاریم. گزارش آزمون را متخصص مرکز با شما در میان می‌گذارد.</p>
  <p class="muted small">می‌توانید این صفحه را ببندید.</p>
</section>`;
}

function expiredPage(text) {
  return `<section class="card narrow center-text">
  <h1>آزمون در دسترس نیست</h1>
  <p>${esc(text)}</p>
</section>`;
}

function notFoundPage() {
  return `<section class="card narrow center-text">
  <h1>صفحه پیدا نشد</h1>
  <p><a href="/">بازگشت به صفحه‌ی اصلی</a></p>
</section>`;
}

function landingPage() {
  return `<section class="hero">
  <div class="hero-text">
    <h1>سامانه‌ی آزمون‌های روان‌شناسی</h1>
    <p class="lead">مراکز مشاوره و درمان از این سامانه برای ارزیابی‌های استاندارد و محرمانه استفاده می‌کنند.</p>
    <p><a class="btn btn-primary" href="/login">ورود کادر مرکز</a></p>
  </div>
  <div class="hero-note card">
    <h2>اگر QR یا لینک آزمون دارید</h2>
    <p>کد QR را که منشی نشان داده با دوربین گوشی بخوانید. لینک فقط یک‌بار و تا ۲۴ ساعت معتبر است.</p>
  </div>
</section>`;
}

module.exports = {
  CHOICES,
  loginPage,
  installGate,
  installWizard,
  installDone,
  invalidInvite,
  stepper,
  registerPage,
  instructionsPage,
  testPage,
  finishPage,
  expiredPage,
  notFoundPage,
  landingPage,
};
