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

## 3. ساختار پوشه‌ها (پیاده‌سازی نهایی)
```
platform/
├── server.js            # نقطه ورود (cPanel NODE_APP_ENTRY) — استارت + مدیریت shutdown
├── app.js               # تنظیمات Express: view engine، static، session، مسیرها
├── package.json
├── .env.example
├── README.md            # راهنمای نصب cPanel
├── INSTALL.md           # راهنمای گام‌به‌گام میزبان
├── src/
│   ├── config.js        # parser ساده .env + isInstalled()/markInstalled()
│   ├── db/
│   │   ├── pool.js      # mysql2 pool + query/queryOne/withTransaction (فقط prepared)
│   │   ├── schema.sql   # DDL کامل (۱۵ جدول، utf8mb4)
│   │   └── sessionStore.js # store مبتنی بر MySQL برای express-session
│   ├── services/
│   │   ├── neoFFI.js    # بانک ۲۵۰ سوال NEO-FFI + ۵ سوال validation + SCALE
│   │   ├── examEngine.js# موتور انطباق‌پذیر (buildPlan + getNextQuestion)
│   │   └── scoring.js   # نمره، Cronbach-proxy، اطمینان، تفسیر، هشدارها
│   ├── middleware/
│   │   ├── auth.js      # requireLogin/requireSuperAdmin/requireCenterStaff + ایزولاسیون
│   │   └── antiCheat.js # validateTiming، logEvent، flag_count، انقضای جلسه
│   ├── routes/
│   │   ├── install.js   # جادوگر نصب (تست اتصال، اجرای schema، بذر، .env)
│   │   ├── auth.js      # ورود/خروج + محدودیت نرخ (brute-force)
│   │   ├── admin.js     # ابرمدیر: مراکز، بسته‌ها، تخصیص دستی، کاربران
│   │   ├── center.js    # مرکز: بیماران، درخواست آزمون، QR، جلسات
│   │   ├── patient.js   # بیمار: ثبت‌نام اجباری، جریان آزمون، API پاسخ/رویداد
│   │   └── analytics.js # فهرست گزارش‌ها، گزارش تفصیلی، داشبورد تحلیلی
│   ├── views/           # EJS: partials, auth/, install/, admin/, center/, exam/, analytics/
│   └── public/          # css/style.css + js/exam.js (ضدتقلب کلاینت)
└── dist/                # خروجی zip ها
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
  برای هر factor: pool تصادفی → baseline = min_per_factor (20) + ذخیره تا reserve_additional (10)
  پخش round-robin با چرخش اشاره‌گر بین پارامترها → هرگز دو سوال یک پارامتر پشت‌سرهم
  (اگر فقط یک پارامتر باقی بماند، متوقف می‌شویم — رعایت قاعده بدون پشت‌سرهم مقدم است)
  درج validation: هر ۱۰ سوال یکی از ۵ سوال اعتبارسنجی (در صورت باقی‌ماندن، در انتها)

getNextQuestion(plan, answeredIds, lastFactor, confidences, test, factors):  # در زمان اجرا
  از ابتدای برنامه: پاسخ‌داده‌شده → رد
  validation → همیشه نمایش
  پارامتر به confidence_threshold رسیده و حداقل baseline پاسخ دارد → پرش (skip)
  پارامترش برابر lastFactor → رد (قاعده بدون پشت‌سرهم در نمایش)
  وگرنه → همان سوال. اگر هیچچیز نماند → null → پایان آزمون

اطمینان (scoring.computeConfidence): ترکیب alpha-proxy (بر پایه تعداد پاسخ نسبت به baseline)،
نمره تعداد، و واریانس پاسخ‌ها → 0..1؛ آستانه پیش‌فرض 0.75.
```

## 7. جلوگیری از تقلب (antiCheat)
- رویدادهای قابل ثبت: `tab_switch, copy, paste, right_click, blur, devtools, timeout_low, timeout_high`
- هر رویداد → `session_events` → بازشماری `exam_sessions.flag_count`
- اعتبارسنجی زمان پاسخ سرور-سمت: کمتر از ۳ ثانیه یا بیشتر از ۱۸۰ ثانیه → رد پاسخ + ثبت رویداد
- حداکثر مدت جلسه: ۹۰ دقیقه → `status=expired`
- سمت کلاینت (`public/js/exam.js`): مسدودسازی copy/paste/contextmenu، میان‌برهای Ctrl+C/V/U/S/P/F12،
  تشخیص مخفی‌شدن صفحه (visibilitychange/blur)، نمایش هشدار، سقف ۵ رویداد
- رویدادها در گزارش نمایش داده می‌شوند (ستون رویداد ضدتقلب) — تصمیم نهایی با متخصص

## 8. دستهای امنیتی (وضعیت پیاده‌سازی)
- bcryptjs cost 10، رمز عبور حداقل ۶ کاراکتر (در فرم نصب/کاربر)
- Cookie: httpOnly, sameSite=lax، امضای session با APP_SECRET (بعد از نصب از .env)
- `req.session.regenerate` هنگام ورود (جلوگیری از session fixation)
- XSS: خروجی EJS با `<%= %>` escape می‌شود؛ `<%- %>` فقط برای partialهای داخلی
- محدودیت نرخ ورود: ۵ تلاش ناموفق در ۱۰ دقیقه → قفل ۱۰ دقیقه (در حافظه)
- محافظت مالکیت: تمام queryهای مرکز با `center_id` کاربر فیلتر می‌شوند؛ گزارش‌ها نیز
- CSRF: کوکی SameSite=Lax (MVP) — توکن CSRF صریح در نقشه راه
- `sameSite=lax` + httpOnly؛ بدون دسترسی کلاینت به توکن‌ها
- پس از نصب: فلگ `.neosaas_installed` → `/install` غیرفعال و ریدایرکت

## 9. وظایف تست
- تمام routeها باید تست شده باشند: install, login, session create, patient register, exam answer, scoring.
- حتما `node --check` تمام JS قبل از پکیج‌سازی.

## 10. پکیج‌سازی
- `dist/neosaas-full.zip` (source + docs)
- `dist/neosaas-cpanel-install.zip` (source + install wizard + guide)

## 11. خط‌مشی تغییرات
1. این پرونده را بخوانید.
2. تغییر را در لایه مناسب (Model، Service، Controller) ادامه دهید.
3. `node --check` انجام دهید.
4. پکیج‌سازی را فراموش نکنید.
