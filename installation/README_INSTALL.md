# XSES - Installation Package (MVP)

این بسته شامل همه فایل‌های لازم برای نصب پلتفرم XSES روی هاست cPanel یا سرور لوکال است.

## فایل‌ها و دایرکتوری‌ها

```
installation/
├── xses-mvp-install.zip      # فایل ZIP کامل و آماده‌نصب
└── README_INSTALL.md         # این فایل راهنما
```

## روش نصب روی cPanel (بدون SSH)

1. فایل `xses-mvp-install.zip` را از طریق **cPanel File Manager** یا FTP به پوشه دامنه آپلود کنید و استخراج کنید.
2. در cPanel به بخش **Setup Node.js App** بروید:
   - آپلیکیشن را انتخاب کنید
   - Startup file: `server.js`
   - نسخه Node.js: >= 14
   - دکمه **Start** را بزنید
3. در cPanel بخش **MySQL Databases** یک دیتابیس و کاربر بسازید.
4. آدرس `https://your-domain.com/install` را باز کنید و مراحل نصبWizard را انجام دهید:
   - اتصال به MySQL
   - import schéma (جداول)
   - ساخت حساب Super Admin
   - نوشتن `.env` و علامت نصب
5. وارد داشبورد مدیر شوید → مرکز، بسته، کاربر، و آزمون را اضافه کنید.

## روش نصب روی لوکال (توسعه و تست)

1. فایل ZIP را استخراج کنید.
2. در ترمینال:
   ```bash
   npm install
   cp .env.example .env
   # مقادیر DB_HOST, DB_USER, DB_PASSWORD, DB_NAME را در .env تنظیم کنید
   npm start
   ```
3. مرورگر را باز کنید و به `http://localhost:3000/install` بروید.
4. مراحل نصبWizard را انجام دهید.

## نقش‌های کاربری

- **super_admin**: مدیریت کل سیستم، Centers، بسته‌ها، کاربران، بانک سوالات
- **center_admin**: مدیریت مرکز، مراجعین، جلسات، Reports
- **receptionist**: ثبت مراجع، تولید QR، نظارت بر جلسات
- **candidate (بدون لاگین)**: اسکن QR → ثبت‌نام → آزمون → گزارش

## مسیرهای مهم

- `/install` — نصبWizard (بعد از نصب غیرفعال می‌شود)
- `/login` — ورود
- `/admin/*` — داشبورد مدیریت کل
- `/center/*` — داشبورد مرکز
- `/receptionist/*` — داشبورد منشی
- `/test/start?token=...` — شروع آزمون از طریق QR
- `/test/take?token=...` — لینک آزمون (CAT)
- `/test/result?token=...` — گزارش نهایی

## امنیت

- JWT access (۱۵ دقیقه) + refresh (۷ روز) در کوکی httpOnly
- همه کوئری‌ها بر اساس `center_id` فیلتر می‌شوند (ایزولاسیون مراكز)
- ضد تقلب: پنهان شدن تب، کپی، کلیک راست، شمارش تخلف، پایان خودکار در حداکثر تخلف
- آیتم‌های معکوس، مقیاس‌های صحت (lie / infrequency / consistency)
- منقضی شدن جلسه بر اساس زمان محدود

## نکات تولید

- مقیاس مرجع (norms) پیش‌فرض میانگین ۳.۰ و انحراف ۰.۸ است؛ در جدول `norms` مقیاس محلی را وارد کنید.
- در `.env` مقادیر `JWT_SECRET`، `JWT_REFRESH_SECRET` و `COOKIE_SECRET` را تغییر دهید.
- برای کوکی secure، HTTPS را در cPanel فعال کنید.
- مسیر `/install` بعد از تنظیم `installed=1` در جدول `settings` غیرفعال می‌شود.

---

**XSES** - پلتفرم آزمون روانشناسی حرفه‌ای (NEO PI-R) - نسخه MVP