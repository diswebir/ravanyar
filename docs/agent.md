# agent.md — بلوپرینت و دستورالعمل کامل کد (NEOSAAS)

> این پرونده بلوپرینت کامل پلتفرم است. هر Agent یا توسعه‌دهنده باید این را قبل از تغییر کد بخواند.

## 1. اهداف سیستم
پلتفرم SaaS حرفه‌ای آزمون‌های روانشناسی (Node.js + Express + MySQL + EJS) که روی **cPanel بدون SSH** نصب می‌شود. SaaS چندمرکز با **ایزولاسیون کامل داده**، بسته‌بندی مجوز، نشست QR، ثبت‌نام اجباری، موتور انطباق‌پذیر هوشمند (NEO-FFI)، جلوگیری از تقلب، و تحلیل حرفه‌ای.

## 2. قوانین غیرقابل تغییر
1. **بدون ماژل نیتیو**: تمام dependencyها ساپ JavaScript (bcryptjs، mysql2، ...) — در cPanel بدون SSH قابل compile نیستند.
2. **بدون build step**: EJS server-side، نگاشت مستقیم.
3. **فقط MySQL**: ممنوعیت SQLite/Mongo/مخاطع دیگر.
4. **prepared statements فقط**: هیچ string-concat در SQL مجاز نیست.
5. **ایزولاسیون مراکز**: هر query center باید `center_id = session.center_id` داشته باشد.
6. **UI فارسی RTL**، بدون وابستگی به CDN خارجی (CSS/JS locally).
7. **سخت‌گیر در ورودی**: express-validator + escape اوتوماتِ EJS.

## 3. ساختار پوشه‌ها (پیاده‌سازی نهایی MVP)
```
platform/
├── server.js            # نقطه ورود (cPanel NODE_APP_ENTRY) — استارت + مدیریت shutdown
├── app.js               # Express: امنیت پایه، CSRF (مبدأ)، نشست، محافظ نصب، مسیرها
├── package.json         # وابستگی‌ها: express, ejs, mysql2, bcryptjs, express-session, express-validator, qrcode
├── .env.example · README.md · INSTALL.md
├── tests/               # node:test — neoFFI, engine, scoring, config, json, antiCheat, access, views
├── src/
│   ├── config.js        # parser/writer امن .env (مقادیر JSON-quoted) + isInstalled/markInstalled
│   ├── db/
│   │   ├── pool.js      # mysql2 pool (lazy) + query/queryOne/withTransaction (فقط prepared)
│   │   ├── json.js      # parseJsonCol: ستون‌های JSON که mysql2 خودش تجزیه می‌کند (و رشته)
│   │   ├── schema.sql   # DDL (۱۵ جدول، utf8mb4)
│   │   └── sessionStore.js # store مبتنی بر MySQL برای express-session
│   ├── services/
│   │   ├── neoFFI.js    # بانک NEO-FFI: ۵ عامل × ۵۰ سوال (۲۵ مثبت + ۲۵ معکوس) + ۵ اعتبارسنجی + SCALE
│   │   ├── examEngine.js# buildPlan (برنامه کامل) + nextQuestion (انطباق‌پذیر)
│   │   ├── scoring.js   # نمره نسبی، دقت/اطمینان، برچسب سطح، هشدارهای اعتبار، METHOD_NOTE
│   │   └── packages.js  # بسته فعال مرکز، آزمون‌های پوشش‌داده‌شده، سهمیه (از granted_at)
│   ├── middleware/
│   │   ├── auth.js      # verifySession (حساب/مرکز فعال)، requireLogin/SuperAdmin/CenterStaff، canAccessCenter
│   │   └── antiCheat.js # classifyTiming، logEvent (شمارش flag_count)، isExpiredSeconds
│   ├── routes/          # install, auth, admin, center, patient, analytics
│   ├── views/           # EJS: partials (head/header/footer)، auth، install، admin، center، exam، analytics
│   └── public/          # css/style.css (طراحی سراسری RTL) · js/exam.js · js/app.js
└── dist/ (خروجی zip، خارج از Git)
```

## 4. دیتابیس (جدول‌ها — مطابق schema.sql نهایی)
- `centers(id, name, code?, phone, email, address, is_active, created_at)`
- `users(id, name, email UNIQUE, password_hash, role[super_admin|center_admin|center_staff], center_id?, is_active, created_at)`
- `tests(id, code UNIQUE, title, description, language, min_per_factor, max_per_factor, reserve_additional, total_max, confidence_threshold, is_active, created_at)`
- `factors(id, test_id, code, name, description, position)` — UNIQUE(test_id, code)
- `items(id, test_id, factor_id?(NULL برای validation), kind[standard|adaptive|validation], text, position, keying[normal|reverse], check_flag, check_type?, expected_value?, related_factor?, difficulty, is_active)` — UNIQUE(test_id, factor_id, position)
- `packages(id, name UNIQUE, description, test_ids JSON, max_patients, duration_days, price, is_active, created_at)`
- `center_packages(id, center_id, package_id, max_patients_override?, granted_by?, granted_at?, expires_at?, is_active, created_at)` — تخصیص دستی ابرمدیر
- `patients(id, center_id, full_name, national_code?, phone?, birth_year?, gender?, notes?, created_at)` — UNIQUE(center_id, national_code)
- `exam_sessions(id, token UNIQUE, patient_id, center_id, test_id, status[pending|in_progress|completed|cancelled|expired], item_plan JSON, patient_snapshot JSON, answered_count, flag_count, registered_at?, started_at?, completed_at?, created_by?, created_at)`
- `session_events(id, session_id, type, payload JSON, created_at)`
- `session_answers(id, session_id, item_id, factor_id?, value, elapsed_ms, created_at)` — UNIQUE(session_id, item_id)
- `reports(id, session_id UNIQUE, patient_id, center_id, test_id, scores JSON, confidence JSON, warnings JSON, warnings_count, overall_score, overall_confidence, flag_count, total_items, created_at)`
- `settings(skey PK, svalue)`
- `web_sessions(sid PK, sess JSON, expires_at)` — store نشست وب
- `install_meta(id, installed_at, version)`

## 5. روند کلی نشست (مسیرهای نهایی)
1. منشی: `POST /center/new-exam` → بیمار + آزمون (با بررسی پوشش بسته و سقف) → `exam_sessions` با token.
2. صفحه `GET /center/exams` → کد QR (توکن یک‌بارمصرف) + لینک `/exam/:token`.
3. بیمار: `GET /exam/:token` → ثبت‌نام اجباری `POST /exam/:token/register` (نام/سن/جنسیت/تحصیل → patient_snapshot) → `GET /exam/:token/take`.
4. کلاینت: `GET /exam/:token/question` (سوال بعدی از موتور) → `POST /exam/:token/answer` (با elapsed_ms و اعتبارسنجی زمان) → تا پایان.
5. رویدادهای تقلب: `POST /exam/:token/event` → `session_events` + `flag_count`.
6. پایان: موتور سوالی ندهد → `finalizeSession` → scoring → `reports` + `status=completed` (یا `POST /exam/:token/finish`).
7. مرکز: `GET /center/exams` → «مشاهده گزارش» → `GET /analytics/report/:id` (با بررسی مالکیت مرکز).

## 6. موتور انطباق‌پذیر (examEngine) — منطق پیاده‌سازی‌شده
```
buildPlan(test, factors, items, validationItems):
  برای هر عامل: استخر تصادفی تا سقف max_per_factor (پیش‌فرض ۵۰) — کل بانک، نه سقف ثابت ۳۰
  پخش round-robin با ترتیب تصادفی؛ هرگز دو سوال استاندارد پشت‌سرهم از یک عامل
  درج اعتبارسنجی: هر ۱۰ سوال استاندارد یکی از ۵ سوال اعتبارسنجی (باقی‌مانده‌ها در انتها)

nextQuestion(plan, answeredIds, states, lastItemId):   # lastItemId = آخرین سوال «پرسیده‌شده» (ترتیب پاسخ)
  از ابتدای برنامه، پاسخ‌داده‌شده‌ها رد می‌شوند
  validation → همیشه اولویت دارد
  عامل قابل‌اعتماد (reliable) → پرش انطباقی
  عامل همان lastFactor → رد (قاعده بدون پشت‌سرهم)
  اولین کاندید باقی‌مانده → پاسخ بعدی
  اگر فقط عامل ناقصِ مسدود‌شده باقی مانده باشد، یک سوال ذخیره (reserve) از عامل قابل‌اعتماد دیگر
  (نه lastFactor) درج می‌شود تا عامل ناقص به دقت برسد؛ وگرنه null → پایان

دقت و اطمینان (scoring.precision):
  SE = max(SD, 0.8) / √n    (کف SD برای جلوگیری از اطمینان کاذب در پاسخ‌های یکنواخت)
  confidence = min(1, 0.25 / SE)                 — هدف SE = 0.25
  reliable = n ≥ min_per_factor (۲۰) AND confidence ≥ confidence_threshold (۰٫۸۰)

شبیه‌سازی (۶۰۰ جلسه، پاسخ تصادفی/متوسط/افراطی): هیچ تخلف پشت‌سرهم، و همه عامل‌ها به دقت هدف رسیدند.
میانه ≈ ۱۰۵ سوال (پاسخ متوسط) تا ≈ ۱۱۶ (تصادفی)؛ پاسخ‌های افراطی تا ≈ ۲۱۲ سوال.
```

## 7. جلوگیری از تقلب (antiCheat) — سطح حرفه‌ای پایه
- رویدادهای ثبت‌شده: `tab_switch, copy, paste, right_click, blur, devtools, timeout_low, timeout_high`
- هر رویداد → `session_events` → بازشماری `exam_sessions.flag_count` (فقط رویدادهای پرچم‌دار)
- زمان پاسخ: کمتر از ۲ ثانیه یا بیشتر از ۱۸۰ ثانیه → **پرچم** (`timeout_low/high`) ولی **رد نمی‌شود**
  (بیمار گیر نمی‌کند؛ گزارش نشان می‌دهد). پاسخ همیشه ذخیره می‌شود.
- انقضای جلسه: بیش از ۹۰ دقیقه از شروع → `status=expired` (با `TIMESTAMPDIFF` در MySQL، بدون اختلاف منطقه زمانی)
- سمت کلاینت (`public/js/exam.js`): copy/cut/paste/contextmenu/dragstart مسدود؛ Ctrl+C/V/X/U/S/P و F12 / Ctrl+Shift+I/J/C
  → پیش‌گیری + ثبت. خروج از تب: `visibilitychange` و `blur` برای یک رویداد دو بار فعال می‌شوند؛
  پنجره ۱٫۲ ثانیه‌ای، `blur` تکراری را حذف می‌کند.
- سقف هشدار به کاربر: `FLAG_LIMIT = 5` (پیام هشدار؛ سرور همچنان شمارش می‌کند)
- گزارش: تعداد پرچم در کارت «اطمینان و پایش رفتار» و فهرست جلسات؛ داشبورد: جلسات با ۳ پرچم یا بیشتر

## 8. دستهای امنیتی (وضعیت پیاده‌سازی)
- bcryptjs cost 10؛ حداقل رمز عبور ۸ کاراکتر (نصب، کاربر، مرکز)
- Cookie: httpOnly، sameSite=lax، `secure: 'auto'` (روی HTTP کار می‌کند، روی HTTPS امن می‌شود)؛ نشست در MySQL
- `req.session.regenerate` هنگام ورود (جلوگیری از session fixation)
- `verifySession` در هر درخواست: کاربر یا مرکز غیرفعال → نشست پاک و خروج
- `safeNext`: ریدایرکت پس از ورود فقط به مسیر داخلی؛ `//host` و `/\host` رد می‌شوند
- XSS: خروجی EJS با `<%= %>`؛ `<%- %>` فقط برای partialهای داخلی و JSON امن
- محدودیت نرخ ورود: ۵ تلاش ناموفق در ۱۰ دقیقه → قفل ۱۰ دقیقه (در حافظه، با سقف اندازه)
- CSRF: بررسی مبدأ (Origin) برای همه درخواست‌های تغییردهنده + SameSite=Lax
- جداسازی مرکز: هر query مرکز با `center_id` کاربر فیلتر می‌شود؛ `canAccessCenter` برای گزارش‌ها
- پیام‌های خطای دیتابیس در نصب ترجمه می‌شوند؛ `.env` با مقادیر JSON-quoted (کاراکترهای ویژه ایمن)
- پس از نصب: فلگ `.neosaas_installed` → `/install` غیرفعال و ریدایرکت
- ابرمدیر: تخصیص بسته، لغو تخصیص، فعال/غیرفعال‌سازی مراکز و کاربران؛ از غیرفعال‌کردن حساب خود جلوگیری می‌شود
- ثبت بیمار: سقف بسته (بیماران ثبت‌شده از زمان واگذاری) در سرور اعمال می‌شود؛ تخصیص جدید بسته قبلی را لغو می‌کند

## 9. تست‌ها (`npm test` → `node --test tests/*.test.js`)
- `neoFFI.test.js`: ۵۰/۲۵ سوال هر عامل، بدون تکرار، فارسی خالص، سوال‌های اعتبارسنجی، مقیاس
- `engine.test.js`: ۲۵۰+۵ برنامه، بدون تکرار، بدون پشت‌سرهم، اعتبارسنجی هر ۱۰، سقف، پرش انطباقی، شبیه‌سازی ۲۵ جلسه
- `scoring.test.js`: کلیدگذاری معکوس، نمره نسبی، برچسب سطح، روش‌شناسی، هشدارهای اعتبار، اطمینان
- `config.test.js`: خواندن .env با کاراکترهای ویژه · `json.test.js`: ستون‌های JSON (شیء/رشته)
- `antiCheat.test.js`: زمان‌بندی پاسخ، انقضای جلسه (ثانیه MySQL)
- `access.test.js`: جداسازی مراکز، ریدایرکت امن
- `views.test.js`: رندر دود همه قالب‌ها با داده ساختگی (خطای متغیر تعریف‌نشده را می‌گیرد)
- تست‌های مسیرهای دیتابیس (ثبت‌نام، پاسخ، تخصیص بسته) نیاز به MySQL دارند و در محیط بدون دیتابیس اجرا نمی‌شوند؛
  این مسیرها با بررسی ستون‌ها در برابر `schema.sql` و اجرای سرور (`/healthz`, `/install`, `/auth/login`) کنترل شده‌اند.
- قبل از پکیج‌سازی: `node --check` تمام JS و `npm test` باید سبز باشد.

## 10. پکیج‌سازی
- خروجی نهایی MVP: `installion/neosaas-mvp-install.zip` (کد + نصب‌کننده + راهنما، بدون `node_modules`، `.env` و فلگ نصب)
- کاربر پس از استخراج: `npm install --omit=dev` در cPanel (یا آپلود node_modules) → تنظیم Node.js App → `/install`
- پوشه `dist/` و `node_modules/` در Git نیستند (`.gitignore`)

## 11. خط‌مشی تغییرات
1. این پرونده را بخوانید.
2. تغییر را در لایه مناسب (Model، Service، Controller) ادامه دهید.
3. `node --check` انجام دهید.
4. پکیج‌سازی را فراموش نکنید.
