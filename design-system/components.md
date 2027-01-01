# کاتالوگ کامپوننت‌های روان‌کلینیک (EJS / HTML)

تمام الگوهای زیر مستقیماً با [`public/css/tokens.css`](../public/css/tokens.css) و [`public/css/style.css`](../public/css/style.css) کار می‌کنند و در هر دو حالت روشن و تاریک یکسان عمل می‌کنند.

---

## ۱. سرصفحه (Page Head)

```html
<div class="page-head">
  <div>
    <h1>عنوان صفحه</h1>
    <p>توضیح کوتاه و کاربردی برای هدف این صفحه</p>
  </div>
  <div class="head-actions no-print">
    <a href="/secondary" class="btn btn-secondary">اقدام فرعی</a>
    <a href="/primary" class="btn btn-primary">+ اقدام اصلی</a>
  </div>
</div>
```

---

## ۲. کارت استاندارد و گرید KPI

```html
<div class="grid-4" style="margin-bottom:20px">
  <div class="kpi">
    <div class="kpi-label">عنوان شاخص</div>
    <div class="kpi-value">۴۸</div>
    <div class="kpi-sub">توضیح تکمیلی</div>
  </div>
</div>

<div class="card">
  <div class="card-head">
    <div>
      <h2>عنوان بخش</h2>
      <small class="muted">زیرعنوان اختیاری</small>
    </div>
    <a href="/more" class="btn btn-secondary btn-sm">مشاهده همه</a>
  </div>
  <!-- محتوا -->
</div>
```

---

## ۳. دکمه‌ها (Buttons)

| کلاس | کاربرد |
| --- | --- |
| `.btn .btn-primary` | یک اقدام اصلی در هر بخش (مشکی جوهری / سفید گرم در تاریک) |
| `.btn .btn-accent` | تأکید مثبت / اقدام نفر اول (زمرد مات) |
| `.btn .btn-violet` | اقدام مرتبط با پرونده زوج / نفر دوم (زرشکی مات) |
| `.btn .btn-secondary` | اقدامات فرعی با کادر ظریف |
| `.btn .btn-danger` | حذف و اقدامات مخرب مستقیم |
| `.btn .btn-ghost-danger` | اقدامات حساس ثانویه مثل «تأیید نهایی و قفل گزارش» |
| `.btn .btn-ghost` | اقدامات فرعی کم‌تأکید مثل «چاپ کارت‌ها» یا «پاک کردن جست‌وجو» (در سایدبار خودکار تمام‌عرض می‌شود) |
| `.btn-sm` / `.btn-lg` | اندازه‌های کوچک و بزرگ |

---

## ۴. نشانگرها (Badges)

```html
<span class="badge b-ok">معتبر</span>
<span class="badge b-warn">نیازمند بررسی</span>
<span class="badge b-danger">نامعتبر</span>
<span class="badge b-info">در حال انجام</span>
<span class="badge b-violet">زوج</span>
<span class="badge b-muted">پیش‌نویس</span>
```

---

## ۵. کارت خلاصه زوج (جایگزین گرادیان قبلی)

```html
<div class="couple-summary-card">
  <div class="couple-summary-body">
    <span class="ui-eyebrow">تحلیل مشاوره پیش از ازدواج</span>
    <h2>هم‌خوانی خوب (مکمل)</h2>
    <p class="muted">
      مقایسه <strong class="p1-text">نفر اول</strong> و <strong class="p2-text">نفر دوم</strong>.
    </p>
  </div>
  <div class="score-ring">
    <strong>۷۴</strong>
    <span>از ۱۰۰</span>
  </div>
</div>
```

---

## ۶. میز کار یادداشت بالینی (Clinical Note Workbench)

```html
<div class="card note-card no-print">
  <div class="card-head">
    <div>
      <h2>یادداشت و جمع‌بندی مشاور زوج</h2>
      <small class="muted">پیش‌نویس محرمانه پرونده · قابل ویرایش تا زمان قفل نهایی</small>
    </div>
    <span class="badge b-muted">پیش‌نویس</span>
  </div>

  <div class="note-chips" aria-label="سرفصل‌های آماده یادداشت">
    <button type="button" class="note-chip" data-insert-target="note-id" data-insert-text="• نقاط قوت مشترک: ">+ نقاط قوت</button>
    <button type="button" class="note-chip" data-insert-target="note-id" data-insert-text="• توافق‌های کلیدی: ">+ توافق‌های کلیدی</button>
  </div>

  <form method="post" action="/resource/note">
    <input type="hidden" name="_csrf" value="<%= csrf %>">
    <textarea id="note-id" name="psychologist_note" class="ui-textarea" data-note-input maxlength="6000" placeholder="جمع‌بندی جلسه را بنویسید..."></textarea>
    <div class="note-footer">
      <div class="note-footer-right">
        <button type="submit" class="btn btn-primary">ذخیره یادداشت</button>
        <span class="note-count" data-count-for="note-id">۰ / ۶۰۰۰</span>
      </div>
      <button type="submit" form="lock-form" class="btn btn-ghost-danger btn-sm">تأیید نهایی و قفل گزارش</button>
    </div>
  </form>
  <form id="lock-form" method="post" action="/resource/lock" data-confirm="آیا از قفل نهایی مطمئن هستید؟">
    <input type="hidden" name="_csrf" value="<%= csrf %>">
  </form>
</div>
```

---

## ۷. گزینه‌های آزمون (Likert)

```html
<button type="submit" name="choice" value="0" data-choice="0" class="likert-btn">
  <span><strong>الف:</strong> کاملاً مخالفم <span class="prev-badge" hidden>(انتخاب فعلی شما)</span></span>
  <span class="likert-key">۱</span>
</button>
```

حالت‌ها به‌صورت خودکار فقط با توکن‌ها استایل می‌شوند:
- عادی: `--surface-alt` + `--border-strong`
- `:hover`: `--accent-soft` + `--accent` (بدون override روی `.is-selected` یا `.is-previous`)
- `.is-previous` (پاسخ ثبت‌شده قبلی): `--p2-soft` + `--p2`
- `.is-selected` (در حال ارسال): `--accent-soft` + کادر داخلی `--accent` + متن `--text` + کلید عددی `--accent` (بدون سفیدشدن یا فلش تیره/روشن)

---

## ۸. جدول قابل فیلتر و مرتب‌سازی

```html
<div class="filter-toolbar no-print" data-filter-target="#my-table">
  <div class="chip-group">
    <button type="button" class="chip is-active" data-tbl-filter="all">همه</button>
    <button type="button" class="chip" data-tbl-filter="tag1">فیلتر ۱</button>
  </div>
  <input data-tbl-search="#my-table" class="tbl-search" placeholder="جست‌وجو...">
</div>
<div class="table-wrap">
  <table id="my-table">
    <thead>
      <tr><th><button type="button" class="sort-btn" data-sort-table="#my-table" data-sort-col="0">ستون</button></th></tr>
    </thead>
    <tbody>
      <tr data-tags="tag1"><td data-val="1">مقدار</td></tr>
    </tbody>
  </table>
</div>
```

---

## ۹. نمودارها (Data-Driven Containers)

```html
<div data-chart="domain-ranges" data-config='<%= JSON.stringify(...) %>'></div>
<div data-chart="radar" data-config='<%= JSON.stringify(...) %>'></div>
<div data-chart="facet-profile" data-config='<%= JSON.stringify(...) %>'></div>
<div data-chart="domain-dumbbell" data-config='<%= JSON.stringify(...) %>'></div>
<div data-chart="facet-gaps" data-sort="gap" data-domain="all" data-config='<%= JSON.stringify(...) %>'></div>
<div data-chart="harmony" data-config='<%= JSON.stringify(...) %>'></div>
<div data-chart="bar" data-config='<%= JSON.stringify(...) %>'></div>
<div data-chart="facet-mini" data-config='<%= JSON.stringify(...) %>'></div>
<div data-chart="dash-trend" data-config='<%= JSON.stringify({ days }) %>'></div>
<div data-chart="dash-donut" data-config='<%= JSON.stringify({ centerValue, centerLabel, items }) %>'></div>
```

پس از هر جابه‌جایی PJAX یا تغییر تم روشن/تاریک، `window.rcRehydrateCharts()` به‌صورت خودکار تمام نمودارها را با رنگ‌های زنده به‌روزرسانی می‌کند.

---

## ۱۰. فهرست پرونده‌های زوج (Couple Dossier List)

به‌جای جدول فشرده در صفحه‌هایی که هر ردیف دو نفر + نوار پیشرفت + چند دکمه دارد، از الگوی `.couple-list-card` / `.couple-row` استفاده کنید:

```html
<div class="filter-toolbar">
  <div class="chip-group">
    <a href="/couples" class="chip is-active">همه <span class="chip-count">۳</span></a>
  </div>
</div>

<div class="card couple-list-card">
  <div class="couple-list">
    <article class="couple-row">
      <div class="couple-row-info">
        <div class="couple-row-head">
          <a href="/couples/1" class="couple-row-title">عنوان پرونده</a>
          <span class="badge b-ok">آماده گزارش</span>
        </div>
        <div class="couple-row-meta">
          <span class="couple-row-date">ثبت: ۱۰ دی ۱۴۰۵</span>
          <span class="couple-meta-sep">•</span>
          <span class="couple-harmony-pill">هم‌خوانی <strong>۶۸ از ۱۰۰</strong></span>
        </div>
      </div>
      <div class="couple-row-partners">
        <div class="cp-partner is-p1">...</div>
        <div class="cp-partner is-p2">...</div>
      </div>
      <div class="couple-row-actions">
        <a href="/couples/1/report" class="btn btn-violet btn-sm">گزارش هم‌خوانی</a>
        <a href="/couples/1" class="btn btn-secondary btn-sm">کارت‌های QR</a>
      </div>
    </article>
  </div>
</div>
```

> **امنیت نقش منشی:** نشانگر `.couple-harmony-pill` و هشدار اعتبار بالینی فقط زمانی رندر می‌شوند که `canViewReports` برقرار باشد.

برای فهرست لینک‌ها و آزمون‌ها (`/assessments`) نیز دقیقاً همین الگوی پرونده‌محور با کلاس‌های `.assess-list` و `.assess-row` (شامل ستون اطلاعات/شناسه/اعتبار، کادر پیشرفت `.assess-prog-box` و ستون دکمه‌های هم‌تراز `.assess-row-actions`) و فیلترهای `.chip` / `.chip.is-danger` با `.chip-count` استفاده می‌شود.

---

## ۱۱. صفحه پرونده مراجع (Asymmetric Clinical Dossier)

در `/clients/:id` از الگوی دو ستون نامتقارن (`66% / 34%`) استفاده می‌شود:
- **هدر هویت (`.cd-hero`):** آواتار تک‌حرفی (`.client-avatar`)، چیپ‌های اطلاعات دموگرافیک (`.demo-chip` و `.phone-chip` با `data-copy-text`) و دکمه `+ صدور QR جدید` که کشوی `#cd-qr-drawer` را با `data-toggle-hidden` باز و بسته می‌کند.
- **ستون اصلی (`.cd-main`):** تاریخچه آزمون‌ها با ردیف‌های فشرده `.assess-row-compact` و کارت پرونده‌های زوج مرتبط (`.couple-mini-card`).
- **ستون کناری چسبان (`.cd-rail`):** خلاصه خواندنی مشخصات (`.cd-dl`) با جابه‌جایی به فرم ویرایش توسط `data-swap-show` / `data-swap-hide` و ناحیه خطر مجزا (`.cd-danger-zone`) فقط برای مدیر (`user.role === 'admin'`).
