# راهنمای کامل نصب XSES روی هاست cPanel

این راهنما نصب را از صفر تا اولین گزارش تمام می‌کند و بعد از هر مرحله می‌گوید
**چطور مطمئن شوید درست انجام شده**. اگر جایی گیر کردید، به
[§۱۲ مرجع خطاها](#۱۲-مرجع-خطاها--کد-به-کد) بروید؛ همان‌جا هر پیام، علت و درمان دارد.

هیچ مرحله‌ای به SSH، ترمینال یا `npm install` نیاز ندارد. همه وابستگی‌ها داخل
خود ZIP هستند.

**زمان مورد انتظار:** ۱۰ تا ۱۵ دقیقه. گام سنگین (ساخت جداول و کاشت بانک) روی
هاست معمولی ۳ تا ۲۰ ثانیه و روی VPS محلی حدود ۱ ثانیه طول می‌کشد.

---

## فهرست

1. [پیش‌نیازها](#۱-پیشنیازها)
2. [ساخت پوشه برنامه](#۲-ساختن-پوشهبرنامه)
3. [ساخت دیتابیس و کاربر](#۳-ساخت-دیتابیس-و-کاربر)
4. [آپلود و استخراج ZIP](#۴-آپلود-و-استخراج-zip)
5. [تعریف اپ Node در cPanel](#۵-تعریف-اپ-node-در-cpanel)
6. [مجوز پوشه‌ها](#۶-مجوز-پوشهها)
7. [ویزارد نصب، گام‌به‌گام](#۷-ویزارد-نصب-گامبهگام)
8. [راستی‌آزمایی با SQL](#۸-راستیآزمایی-با-sql)
9. [فعال کردن cron](#۹-فعال-کردن-cron)
10. [مسیر جایگزین: import دستی](#۱۰-مسیر-جایگزین-import-دستی-در-phpmyadmin)
11. [نصب مجدد، ترمیم، حذف](#۱۱-نصب-مجدد-ترمیم-حذف)
12. [مرجع خطاها](#۱۲-مرجع-خطاها--کد-به-کد)
13. [چک‌لیست پایانی](#۱۳-چکلیست-پایانی)

---

## ۱) پیش‌نیازها

| مورد | حداقل | چطور چک کنم |
| --- | --- | --- |
| هاست cPanel با «Setup Node.js App» | LiteSpeed/Apache + Passenger | در پیشخوان cPanel این آیکون باید باشد |
| Node.js | ۱۸ یا ۲۰ (۱۴ به بالا کار می‌کند) | همان صفحه، منوی Node version |
| MySQL 5.7 / 8 یا MariaDB 10.3+ | با `utf8mb4` | phpMyAdmin → بالای صفحه نسخه را می‌نویسد |
| دیسک | ~ ۶۰ MB | cPanel → Metrics → Disk Usage |
| HTTPS | AutoSSL یا گواهینامه خودتان | Domains → SSL |
| فایل ZIP | `xses-cpanel-install.zip` | از سازنده بگیرید (یا `node tools/build-package.js`) |

**سه چیزی که نصب را خراب می‌کند:** غیرفعال بودن Node.js App، دیتابیسی که کاربر به
آن «Add» نشده، و پوشه `config/` که نوشتنی نیست.

## ۲) ساختن پوشه برنامه

در File Manager یک پوشه بسازید:

- دامنه اصلی → داخل `public_html`
- زیردامنه → پوشه‌ای مثل `/home/USERNAME/portal.example.com` (تمیزتر: فایل‌های
  وب‌ریشه آلوده نمی‌شوند و `.htaccess` خود اپ با بقیه قاطی نمی‌شود)

## ۳) ساخت دیتابیس و کاربر

cPanel → **MySQL® Databases**، به همین ترتیب:

1. **Create Database** → مثلاً `user_xses`
2. **Add New User** → نام کاربری + رمز حداقل ۱۶ نویسه (نمادهای `&` `'` `"` `\` را
   در رمز به‌کار نبرید؛ در فرم نصب مشکل‌ساز می‌شوند)
3. **Add User To Database** → کاربر + دیتابیس + تیک **ALL PRIVILEGES**

> مرحله ۳ را بسیاری جا می‌اندازند: دیتابیس و کاربر ساخته شده ولی به هم **وصل**
> نشده‌اند. خطای آن `ER_DBACCESS_DENIED_ERROR` است (§۱۲).

چهار مقدار را یادداشت کنید: `host` (معمولاً `localhost`)، `database`،
`user` (با پیشوند حساب)، `password`.

## ۴) آپلود و استخراج ZIP

1. File Manager → داخل پوشه مرحله ۲ → **Upload** → ZIP
2. راست‌کلیک روی ZIP → **Extract** در همان پوشه
3. **Refresh** کنید

بعد از استخراج این‌ها باید دیده شوند (هر کدام وظیفه‌ای در نصب دارند):

```
app.js               فایل استارت آپ (در cPanel همین را انتخاب کنید)
server.js            هسته سرور + روتر
package.json         نسخه، اسکریپت‌ها، وابستگی‌ها
.htaccess            قواعد بازنویسی و Passenger
src/                 کد (core, http, modules, domain, services, views)
public/              css, js, img، فونت
database/migrations/ ۰۰۱_core.sql, ۰۰۲_assessment.sql, ۰۰۳_results.sql
database/seeds/      plans.js، neo.js (بانک ۲۹۵ آیتم)
config/              فقط *.example.json (فایل واقعی را ویزارد می‌سازد)
data/                logs, cache, exports, uploads (اگر نیست خودکار ساخته می‌شود)
node_modules/        mysql2 + qrcode-generator
INSTALL-FA.md، RUNBOOK-FA.md، USER-GUIDE-FA.md، README-deploy-first.txt
```

اگر `node_modules` نیست، ZIP ناقص آپلود شده (بسته کامل حدود **۰/۸۴ مگابایت** و
**۲۸۵ فایل** است). ZIP را دوباره آپلود کنید.

## ۵) تعریف اپ Node در cPanel

**Setup Node.js App → Create Application**:

| فیلد | مقدار | نکته |
| --- | --- | --- |
| Node.js version | 18.x یا 20.x | اگر فقط ۱۴ هست، باز هم کار می‌کند |
| Application mode | Production | |
| Application root | پوشه مرحله ۲ | نسبی به `/home/USERNAME` |
| Application URL | دامنه/زیردامنه | |
| Application startup file | **`app.js`** | نه `server.js` |

**Save** و سپس **Restart**. اگر دکمه **Run NPM Install** هست، لازم نیست —
زده‌اید و خطا داد هم مهم نیست (وابستگی‌ها داخل ZIP است).

## ۶) مجوز پوشه‌ها

File Manager → راست‌کلیک → **Change Permissions** → `750` (اگر هاست گیر کرد `755`):

```
config/    data/    data/logs/    data/cache/    data/exports/    data/uploads/
```

فایل‌ها: `app.js` و `server.js` روی `644`. پوشه‌ها **هرگز** `777` نباشند؛
بعضی هاست‌ها به‌خاطر امنیت، پروسه را می‌کشند.

## ۷) ویزارد نصب، گام‌به‌گام

مرورگر: **`https://دامنه-شما/install`** — نوار پیشرفت شش مرحله دارد.

### گام ۱ — پیش‌از‌پیش (`POST /install/preflight`)
بررسی می‌کند: نسخه Node، نوشتنی بودن `config/` و `data/`، حضور `mysql2`،
`baseUrl`، حافظه، منطقه زمانی. **اخطار** (نارنجی) جلوی نصب را نمی‌گیرد،
**خطا** (قرمز) می‌گیرد. درمان هر کدام زیر همان سطر نوشته شده.

### گام ۲ — دیتابیس (`POST /install/database`)
اتصال می‌زند و این کارها را انجام می‌دهد:

- `SELECT VERSION()`، `CURRENT_USER()`
- اگر «ساخت خودکار دیتابیس» را تیک بزنید: `CREATE DATABASE IF NOT EXISTS … utf8mb4`
- `USE database`
- `SHOW VARIABLES LIKE 'character_set_database'` → اگر `utf8mb4` نبود
  `ALTER DATABASE` را امتحان می‌کند (روی cPanel معمولاً مجوزش نیست؛ از همان‌جا
  دیتابیس را با utf8mb4 بسازید)
- `SHOW GRANTS FOR CURRENT_USER()` → کمبود `CREATE/ALTER/INDEX…` را هشدار می‌دهد
- شمارش جدول‌های فعلی و `max_allowed_packet`

**راستی‌آزمایی:** نسخه و نام کاربر در لیست سبز نمایش داده می‌شود.

### گام ۳ — تنظیمات (`POST /install/app`)
نام، عنوان، `baseUrl`، منطقه زمانی (پیش‌فرض `Asia/Tehran`)، تماس پشتیبانی،
`retentionDays`، استخر اتصال. دو فایل نوشته می‌شود:

- `config/app.json` (حالت ۶۴۰)
- `config/secret.json` (حالت ۶۰۰) — کلید امضا، کلید رمزنگاری داده، رمز دیتابیس

**این مرحله را جدی بگیرید:** اگر نوشتن ناموفق باشد، صفحه «خطا در ذخیره تنظیمات»
می‌دهد و ریشه‌اش مجوز پوشه `config/` است (§۶).

### گام ۴ — ساختار و بانک (`POST /install/schema`)
سنگین‌ترین گام. سه کار:

1. اجرای `database/migrations/001..003.sql` — **۴۷ جدول** در موتور InnoDB با
   `utf8mb4_unicode_ci`؛ هر فایل در یک تراکنش و با ثبت در `install_meta`
   (نام فایل + checksum)؛ اجرای دوباره فایل‌های اعمال‌شده را رد می‌کند و
   «already exists» را تحمل می‌کند.
2. کاشت بانک: `seeds/plans.js` (بسته‌ها و تنظیمات پیش‌فرض) و `seeds/neo.js`
   (**۲۹۵ آیتم**، ۳۵ پارامتر، ۳۵۰ سطر هنجار، ۱۷۵ باند، ۲۸۱ بلوک تفسیر،
   ۴ قالب گزارش، اتصال آزمون به همه بسته‌ها). درج‌ها **دسته‌ای** هستند:
   کل گام با ~**۱۲۴ رفت‌وبرگشت** به دیتابیس تمام می‌شود، پس روی هاست‌های کند
   هم در چند ثانیه جمع می‌شود (در نسخه‌های قبلی ۱٬۲۳۸INSERT تک‌تک بود و روی
   بعضی هاست‌ها گام وسط کار می‌برد).
3. شمارش نهایی و نمایش در همان صفحه.

**اگر گام ۴ گیر کرد:** صفحه لاگ زنده دارد. آخرین خط را بخوانید؛ اگر روی یک
جدول خاص ماند، آن جدول از قبل با ساختار دیگری وجود دارد → §۱۱ (نصب مجدد) یا
`DROP TABLE` همان جدول در phpMyAdmin و تکرار گام.

### گام ۵ — سرپرست (`POST /install/admin`)
حساب `platform_owner` با رمز **قوی** (scrypt، N=۳۲۷۶۸) ساخته می‌شود. اگر تیک
«مرکز نمونه» را بزنید، یک مرکز `demo` با مدیر `demo_owner` (رمز `XSES#Demo2026`)
و یک مراجع نمونه می‌سازد — برای تست خوب است، در محیط واقعی **بعداً حذفش کنید**.

### گام ۶ — پایان (`POST /install/finish`)
`config/install.lock` را می‌نویسد (از این لحظه `/install` فقط با ورود سرپرست باز
می‌شود)، توکن کرون را در `config/recovery-token.txt` (حالت ۶۰۰) ذخیره می‌کند،
یک ورود به دفتر حسابرسی ثبت می‌کند و پاسخ آخر این است:

```json
{ "ok": true, "loginUrl": "https://…/login", "cronUrl": "https://…/cron/run" }
```

### اولین کارها
`/login` → ساخت مرکز → بسته → اشتراک (سقف و تاریخ) → ورود مدیر مرکز → منشی →
اولین QR. جزئیات را `USER-GUIDE-FA.md` توضیح می‌دهد.

## ۸) راستی‌آزمایی با SQL

در phpMyAdmin سربره **SQL** این‌ها را اجرا کنید. همه باید عدد غیرصفر بدهند:

```sql
SELECT COUNT(*) FROM test_items;               -- ۲۹۵
SELECT COUNT(*) FROM test_params;              -- ۳۵
SELECT COUNT(*) FROM test_norms;               -- ۳۵۰
SELECT COUNT(*) FROM content_blocks;           -- ۲۸۱
SELECT COUNT(*) FROM plans;                    -- ۴
SELECT COUNT(*) FROM users WHERE role='platform_owner';  -- ۱
SELECT filename, statements FROM install_meta; -- سه فایل مهاجرت + seed
SELECT CHARACTER_SET_NAME, TABLE_COLLATION
  FROM information_schema.TABLES
 WHERE TABLE_SCHEMA=DATABASE() LIMIT 1;        -- utf8mb4 | utf8mb4_unicode_ci
```

و از بیرون:

| آدرس | پاسخ درست |
| --- | --- |
| `GET /healthz` | `"status":"ok"` و `"installed":true` |
| `GET /readyz` | `{"ready":true,"items":295,...}` |
| `GET /install/status.json` | `"installed":true` |
| `GET /login` | صفحه ورود با فرم فارسی |

اگر `/readyz` عدد ۵۰۳ داد، `reason` دقیقاً می‌گوید کدام شرط برقرار نیست:
`not_installed`، `database_unreachable`، `schema_missing` یا `empty_item_bank`.

## ۹) فعال کردن cron

cPanel → **Cron Jobs** → هر ۱۵ دقیقه:

```
*/15 * * * *  /usr/bin/curl -s "https://دامنه-شما/cron/run?token=مقدارِ_فایل" >/dev/null 2>&1
```

توکن = محتوای `config/recovery-token.txt` (یا `security.cronToken` در
`config/app.json`، یا متغیر محیطی `CRON_TOKEN`). برای تست دستی: همان نشانی را در
مرورگر باز کنید؛ JSON با شمار کارها می‌دهد.

## ۱۰) مسیر جایگزین: import دستی در phpMyAdmin

برای هاست‌هایی که اجرای Node محدود دارند یا ویزارد در گام ۴ قطع می‌شود:

1. در phpMyAdmin دیتابیس را با `utf8mb4_unicode_ci` بسازید.
2. فایل‌ها را **به همین ترتیب** Import کنید (هر کدام داخل ZIP در `database/migrations/` است):
   `001_core.sql` → `002_assessment.sql` → `003_results.sql`
3. در cPanel اپ Node را تعریف و Restart کنید.
4. ویزارد را از گام ۱ تا ۳ عادی طی کنید؛ در گام ۴ جداول از قبلوجود دارند و
   مهاجرت‌گر «already exists» را تحمل می‌کند، سپس فقط سیدها اجرا می‌شوند.
5. اگر به خط فرمان دسترسی دارید (VPS یا هاستی که SSH می‌دهد)، می‌توانید کل نصب را
   بدون مرورگر انجام دهید — همان کد ویزارد، بدون خطر timeout:

   ```bash
   node tools/install-cli.js --db-host localhost --db-user user_xses --db-pass '…' \
     --db-name user_xses --base-url https://portal.example.com \
     --admin-user admin --admin-pass '…' --admin-email you@example.com --demo
   ```

   `--dry-run` فقط محیط و فهرست مهاجرت‌ها را نشان می‌دهد؛ `--force` برای اجرای
   دوباره روی نصب قبلی؛ `--json فایل.json` برای تنظیمات تکرارشدنی.

نکته: import دستی `install_meta` را پر نمی‌کند؛ پس بعد از آن، اجرای ویزارد
همه‌چیز را درست ثبت می‌کند.

## ۱۱) نصب مجدد، ترمیم، حذف

| می‌خواهم | چطور |
| --- | --- |
| فقط ساختار را به‌روز کنم | ورود سرپرست → `POST /install/migrate-again` (یا پنل → سیستم) |
| ویزارد دوباره باز شود | `config/install.lock` را موقتاً Delete کنید (داده پاک نمی‌شود) |
| رمز سرپرست را بازیابی کنم | `config/recovery-token.txt` → `/platform/recovery` |
| همه‌چیز را پاک کنم | دیتابیس را در cPanel حذف کنید + پوشه‌های `config/*.json`، `config/install.lock`، `config/recovery-token.txt`، `data/logs`، `data/cache`، `data/exports`، `data/uploads` |
| ارتقا به نسخه جدید | راهنمای `RUNBOOK-FA.md` §۴ (بکاپ → جایگزینی کد → migrate-again → Restart) |

هیچ مهاجرتی داده را حذف نمی‌کند: فقط افزودن جدول/ستون/ایندکس با
`IF NOT EXISTS`، پس اجرای دوباره بی‌خطر است.

## ۱۲) مرجع خطاها — کد به کد

### خطاهای اتصال دیتابیس (ویزارد همین متن‌ها را فارسی نشان می‌دهد)

| کد خطا | یعنی چه | درمان |
| --- | --- | --- |
| `ER_ACCESS_DENIED_ERROR` | نام کاربری/رمز غلط | در cPanel کاربر را دوباره ببینید؛ نام کاربر کامل (`user_name`) باشد |
| `ER_DBACCESS_DENIED_ERROR` | کاربر به این دیتابیس وصل نشده | MySQL Databases → **Add User To Database** → ALL PRIVILEGES |
| `ER_BAD_DB_ERROR` | دیتابیس وجود ندارد | نام را عیناً از cPanel بردارید (پیشوند حساب) |
| `ER_HOST_NOT_PRIVILEGED` | IP مجاز نیست | host = `localhost`، یا Remote Access را باز کنید |
| `ER_NOT_SUPPORTED_AUTH_MODE` | کاربر دیتابیس با پلاگین احرازی ساخته شده که از راه غیرSSL رد و بدل نمی‌شود (`sha256_password`) | در cPanel → MySQL Databases، رمز همان کاربر را یک‌بار **ذخیره مجدد** کنید تا با پلاگین پیش‌فرض ساخته شود؛ یا گزینه `mysql_native_password` را اگر میزبان دارد انتخاب کنید |
| `ECONNREFUSED` | MySQL روی آن پورت نیست | host را `localhost` بگذارید؛ پورت را تغییر ندهید |
| `ETIMEDOUT` / `PROTOCOL_SEQUENCE_TIMEOUT` | دیتابیس جواب نمی‌دهد | شلوغی میزبان؛ چند لحظه بعد دوباره |
| `ENOTFOUND` / `EAI_AGAIN` | نام host حل نمی‌شود | host = `localhost` |
| `EHOSTUNREACH` | از این سرور به آن سرور راه نیست | روی هاست اشتراکی دیتابیس فقط از localhost آزاد است |
| `Too many connections` | سقف اتصال پر شده | `connectionLimit` را در گام ۳ کم کنید (مثلاً ۴) |
| `ERR_TLS_CERT_ALTNAME_INVALID` | SSL روشن، گواهینامه نخوانده | تیک SSL را بردارید (روی localhost لازم نیست) |

### خطاهای خود سامانه

| نشانه | علت | درمان |
| --- | --- | --- |
| `/install` پیام «نصب شده است» می‌دهد | `config/install.lock` هست | طبیعی؛ برای مهاجرت `migrate-again` |
| ۵۰۲/۵۰۳ بعد از Restart | startup file یا Node version | `app.js` + Node ۱۸/۲۰ → Save → Restart → **Make Current Version** |
| ۴۰۴ روی همه مسیرها | `.htaccess` منتقل نشده یا mod_rewrite خاموش | فایل `.htaccess` (نقطه‌دار!) را دوباره استخراج کنید |
| صفحه سفید، لاگ خالی | مسیر Application root اشتباه | ریشه باید پوشه‌ای باشد که `app.js` داخلش است |
| خطای ۱۰۶4 SQL syntax روی جدول `notifications` | بستهٔ قدیمی (ستون `to`) | بستهٔ جدید را استفاده کنید — این ستون `recipient` شد |
| خطای ۱۱۳6 در کاشت بانک | بستهٔ قدیمی (تعداد مقادیر `plan_tests`) | بستهٔ جدید |
| ۱۰۷۱ Specified key too long | نسخه قدیمی با InnoDB COMPACT | در این بسته همه ایندکس‌ها ≤ ۱۹۱ نویسه‌اند؛ اگر خودتان ستون اضافه کردید کوتاه کنید |
| «ثبت نشده» / redirect بی‌پایان به `/install` | نوشتن `config/app.json` شکسته | مجوز §۶؛ دیسک پر نباشد |
| کوکی ذخیره نمی‌شود، ورود برمی‌گردد | `baseUrl` با آدرس واقعی فرق دارد یا HTTPS نبوده | `app.baseUrl` = همان چیزی که در مرورگر هست، با `https://` |
| تاریخ یک روز جلو/عقب | `app.timezone` | روی `Asia/Tehran` + Restart |
| QR باز نمی‌شود | `baseUrl` اشتباه | همان ردیف بالا |
| ۴۲۹ Too Many Requests | سقف نرخ فعال است | یک دقیقه صبر؛ یا در پنل → سیستم سقف را بالا ببرید |
| «ظرفیت بسته پر شده» | اشتراک/سقف جلسه | سرپرست → اشتراک‌ها |

### گزارش خطا بفرستید، نه حدس

از `data/logs/` این دو فایل را دانلود کنید و برای پشتیبانی بفرستید:

```
data/logs/app-YYYY-MM-DD.log      رویدادهای عادی + خطاهای SQL
data/logs/error-YYYY-MM-DD.log    فقط خطاها، با stack
```

## ۱۳) چک‌لیست پایانی

- [ ] `/healthz` → `ok`، `/readyz` → `ready: true` با `items: 295`
- [ ] `SELECT COUNT(*) FROM test_items;` = ۲۹۵
- [ ] `install_meta` سه فایل مهاجرت را دارد
- [ ] `config/secret.json` حالت ۶۰۰ و بیرون از دسترس وب است
- [ ] `config/app.json` → `baseUrl` دقیقاً با آدرس مرورگر یکی است
- [ ] HTTPS فعال و Force HTTPS روشن
- [ ] cron هر ۱۵ دقیقه با توکن درست اجرا می‌شود
- [ ] یک مرکز + اشتراک با سقف مشخص ساخته شده
- [ ] یک QR تستی: ثبت‌نام → رضایت → آزمون کامل → گزارش در پنل
- [ ] چاپ گزارش (Ctrl+P) در A4 راست‌به‌چپ درست است
- [ ] رمز سرپرست و توکن بازیابی در جای امن ذخیره شده
- [ ] مرکز نمونه (`demo`) در محیط واقعی حذف شده
- [ ] بکاپ روزانه دیتابیس در cPanel → Backup configured
- [ ] `data/logs` بعد از تست، بدون خطای جدید است

---

### چه چیزی در این بسته تغییر کرد (برای کسانی که نسخه قبلی را نصب کرده‌اند)

- ستون `notifications.to` → **`recipient`** (نام اول کلمهٔ ذخیره MySQL بود و
  ساخت جدول را با خطای ۱۰۶۴ می‌شکست). اگر از نسخه قبلی ارتقا می‌دهید این
  گزاره را یک‌بار در phpMyAdmin اجرا کنید:
  `ALTER TABLE notifications CHANGE `to` `recipient` VARCHAR(190) NULL;`
- پیام‌های خطای اتصال به **۱۵ کد** تقسیم شده‌اند و هر کدام درمان مخصوص cPanel را
  همان‌جا نشان می‌دهند (مثلاً `ER_DBACCESS_DENIED_ERROR` یعنی کاربر به دیتابیس
  «Add» نشده — شایع‌ترین علت رد شدن گام ۲).
- کاشت بانک دسته‌ای شد (۱٬۲۳۸ رفت‌وبرگشت → ~۱۲۴) تا گام ۴ در مهلت زمانی
  هاست تمام شود.
- شمارهِ مقادیر `plan_tests` اصلاح شد (خطای ۱۱۳۶).
- `/readyz` به‌جای ۵۰۰، کد ۵۰۳ با `reason` می‌دهد.

راهنمای عملیات روزانه: `RUNBOOK-FA.md` — راهنمای کاربری نقش‌ها: `USER-GUIDE-FA.md`.
