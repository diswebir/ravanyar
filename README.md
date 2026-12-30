# پلتفرم آزمون‌های روان‌شناسی (نسخه 1.1.0)

پلتفرم SaaS چندمرکزی برای مراکز روان‌شناسی: بسته‌ی خرید مرکز، QR آزمون، ثبت‌نام مراجعه، آزمون تطبیقی پنج‌عاملی (۳۰ مؤلفه)، اعتبارسنجی پاسخ و گزارش تحلیلی.

## نصب سریع روی cPanel (بدون SSH)
1. زیپ **`installion/psych-platform-installer-1.1.0.zip`** را در پوشه‌ای خارج از `public_html` استخراج کنید.
2. در Setup Node.js App برنامه‌ای با Node 18+ و Startup file = `server.js` بسازید.
3. آدرس سایت را باز کنید؛ ویزارد نصب خودکار به MySQL متصل می‌شود.

راهنمای کامل: [docs/SETUP-CPANEL.md](docs/SETUP-CPANEL.md)

## مستندات
- پلن و محدوده: [docs/PLAN.md](docs/PLAN.md)
- نقشه فنی: [docs/BLUEPRINT.md](docs/BLUEPRINT.md)
- راهنمای توسعه‌دهندگان و عامل‌ها: [agent.md](agent.md)
- زیپ کامل سورس: [installion/psych-platform-full-1.1.0.zip](installion/psych-platform-full-1.1.0.zip)

## توسعه
```bash
npm install
npm test          # تست‌های واحد و HTTP (بدون MySQL)
npm run test:db   # تست یکپارچه با MySQL خالی (TEST_DB_HOST/PORT/USER/PASS/NAME)
npm run build     # تست + ساخت زیپ‌ها در installion/
```

## یادداشت مهم علمی
آیتم‌ها و هنجار این نسخه **روان‌سنجی نشده‌اند**؛ گزارش ابزار غربالگری است و جایگزین تشخیص بالینی نیست. آیتم‌ها اصلی این پروژه‌اند و از NEO-PI-R یا NEO-FFI کپی نشده‌اند.
