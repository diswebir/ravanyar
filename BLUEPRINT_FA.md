# Blueprint فنی — روان‌سنج

## نمای معماری

```text
Browser (RTL) ── HTTPS ── cPanel Node Application (Express)
                                  │
                                  ├── MySQL/MariaDB (tenant-owned data + session store)
                                  ├── config private file (storage/config.json; mode 0600)
                                  └── cPanel-managed TLS, backups and Node runtime
```

در نسخهٔ MVP همه‌چیز یک Node app ماژولار است تا نصب روی هاست اشتراکی و نگهداری ساده باشد. در توسعهٔ تجاری می‌توان لایه‌های API/worker را جدا کرد؛ تا پیش از نیاز سنجی بار، microservice توصیه نمی‌شود.

## اجزای ماژولار فعلی

- `server.js`: مسیریابی و کنترل دسترسی Express، Wizard، session و عملیات SaaS.
- `lib/security.js`: ایجاد توکن opaque و اعتبارسنجی نام دیتابیس.
- `public/`: رابط فارسی RTL، CSS و JavaScript.
- `tests/`: تست واحد و smoke test بدون نیاز به MySQL.
- `storage/`: تنظیمات نصب‌شده و کلید نشست؛ خارج از static root. این مسیر محرمانه است و نباید به Git یا document root وارد شود.

## مدل داده

- `tenants`: مراکز.
- `users`: کاربران و role (`superadmin`, `admin`, `secretary`, `psychologist`).
- `plans`: سهمیهٔ آزمون تکمیل‌شده، تاریخ انقضا، بسته.
- `clients`: پرونده‌ها و زمان رضایت.
- `invitations`: tenant، پرونده، وضعیت، زمان انقضا، hash توکن و hash نشست شروع.
- `answers`: پاسخ‌های یک دعوت (بدون نام/شماره در این جدول).
- `audit_logs`: رخدادهای حداقلی، بدون محتوای پاسخ.
- `sessions`: session store افزونهٔ MySQL.

تمام جدول‌های center-owned باید tenant id را حفظ کنند. در هر query عملیات کاربر مرکز، شرط tenant باید از session احراز‌شده بیاید، نه از پارامتر قابل‌دستکاری فرم/URL. دسترسی superadmin تنها مسیر مجاز cross-tenant است.

## جریان ورود و دعوت

1. Wizard اتصال به دیتابیس موجود را آزمایش می‌کند و فقط جداول لازم را می‌سازد؛ کاربر cPanel باید دیتابیس و یوزر جدا را در پنل بسازد.
2. مدیر سامانه و مدیر مرکز اولیه ساخته می‌شوند. رمزها با bcrypt hash می‌شوند.
3. مرکز، پرونده ایجاد می‌کند؛ مراجع با QR و token تصادفی وارد می‌شود.
4. token خام تنها در QR/session زمان کوتاهی دیده می‌شود؛ دیتابیس hash ۲۵۶بیتی را نگه می‌دارد.
5. کاربر اطلاعات را تأیید/ثبت و رضایت را اعلام می‌کند؛ دعوت به یک نشست مرورگر متصل می‌شود.
6. پاسخ‌ها با endpoint محافظت‌شده ذخیره می‌شوند؛ هنگام تکمیل، سهمیه و وضعیت دعوت در تراکنش به‌روز می‌شود.
7. گزارش متخصص، raw score پنج دامنه و ۳۰ facet را با reverse-key نمایش می‌دهد؛ هیچ هنجار/نمرهٔ T/percentile یا تفسیر بالینی ندارد تا ترجمهٔ فارسی اعتبارسنجی و هنجارگذاری شود.

## مدل محتوا و آزمون

- IPIP-NEO-300 منبع آیتم/key را از dependency با نسخهٔ pinشده می‌خواند؛ ترجمهٔ کاری فارسی در `data/ipip-neo-300-fa-working.json` نگهداری می‌شود. نمایش از ترتیب ثابتِ درهم‌آمیخته استفاده می‌کند تا هر ۱۰ سؤال متوالی از ۱۰ facet متفاوت باشد؛ این ترتیب یک تصمیم پایلوت است، نه هنجار رسمی. متن و keys در HTML مرورگر یا JavaScript ارسال نمی‌شوند، فقط prompt فعلی و گزینه‌های پاسخ می‌آیند.
- `lib/ipip.js` mapping domain/facet را کنترل می‌کند و raw score را سرورمحور جمع می‌زند؛ خروجی `raw-score-only` است. این کد norm table ندارد و T-score/percentile یا interpretation synthesis نمی‌کند.
- مرحلهٔ بعد برای نسخه‌های جدید: metadata/version، locale، منبع/حقوق، checksum، mappingهای پاسخ/کلید، norms مجاز، data access محدود، audit trail و توافق با متخصص. هنجارها/کلید نباید در client bundle یا خروجی عمومی افشا شوند.
- CAT/adaptivity در MVP نیست. اگر روزی بررسی شد، فقط با کالیبراسیون، stop-rule، حقوق مجاز، مطالعهٔ هدف و test مستقل؛ ضریب «اعتماد» ساختگی ممنوع است.

## کنترل‌های امنیتی MVP

- Helmet headers، CSRF session token، same-site cookie، rate-limit ورود، hash رمز با bcrypt.
- شناسه‌های DB با allowlist، ورودی‌ها محدود/اعتبارسنجی و پرس‌وجوهای MySQL پارامتری.
- tenant scoping در عملیات پرونده، دعوت و گزارش.
- درخواست‌های QR کوتاه‌عمر، hash توکن، لغو و نشست واحد برای شروع.
- محدودیت: Express Memory fallback فقط تا زمان نصب؛ پس از Wizard نشست‌ها در MySQL ذخیره می‌شوند. Rate limit چندنمونه‌ای نیازمند store مشترک است.

## ریسک/نیاز باز برای تولید

- آزمون نفوذ مستقل، آزمون cross-tenant end-to-end با دو مرکز، سیاست بازیابی حساب/چرخش رمز، پشتیبان‌گیری و restore آزمایشی.
- قفل‌گذاری و migration نسخه‌دار برای به‌روزرسانی schema موجود (در MVP تمام schema در startup با `CREATE TABLE IF NOT EXISTS` آماده می‌شود؛ تغییرات آینده باید migration باشند).
- CSP فعلی اجازهٔ style inline را برای progress meter می‌دهد؛ پیش از استفادهٔ تجاری nonce-based CSP بررسی شود.
- میزبانی و پردازش اطلاعات حساس در ایران نیازمند بررسی حقوقی/حریم خصوصی، سیاست نگهداری/حذف و قرارداد پردازش است.
- محدودیت cPanel، مقدار حافظه/CPU، process manager، نسخهٔ Node و سازگاری ZIP باید توسط شرکت هاست تأیید شود.
