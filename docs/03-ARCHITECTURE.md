# وثق معماری (Blueprint) — NEOSAAS

## 1. خلاصه معماری
- **فریم‌ورک:** Express.js
- **دیتابیس:** MySQL 5.7+ (mysql2, prepared statements)
- **رندر:** EJS (server-side, بدون build step)
- **ورود:** express-session + session store مبتنی بر MySQL
- **رمزنگاری:** bcryptjs (ساپ JS، بدون compile نیتیو — سازگار با cPanel بدون SSH)
- **QR:** پکیج `qrcode` (تولید روی سرور)
- **uploads:** در MVP فایل آپلود نمی‌شود (multer حذف شد)

## 2. ماژل‌های سیستم
| ماژل | مسئولیت |
|---|---|
| installer | ویزارد نصب: اتصال خودکار MySQL، ایجاد جدول‌ها، seeding |
| auth | ورود/خروج، RBAC، CSRF، limit login |
| admin | مدیر بزرگ: مراکز، بسته‌ها، آزمون‌ها، سوالات، تحلیل |
| center | پنل مرکز: بیماران، نشست‌ها، QR، نتایج (ایزولاسیون کامل) |
| patient | روند بیمار: QR → ثبت‌نام → توضیحات → آزمون → نتیجه |
| examEngine | ایجاد برنامه سوالات انطباق‌پذیر + پردازش ذخایر |
| scoring | نمره‌دهی، اطمینان (α)، تفسیر |
| antiCheat | ثبت رویدادهای security و تقلب |

## 3. چرخه‌های کلیدی

### 3.1 نصب
```
مرورگر /install → فرم دیتابیس → حفظ config.js → اتصال pool → اجرای schema.sql →
seeding (admin, packages, NEO-FFI bank) → .installed → /admin/login
```

### 3.2 نشست و آزمون
```
منشی /center/sessions/new → ایجاد token → رندر QR →
بیماری /p/:token → ثبت‌نام → توضیحات → /p/:token/exam
→ engine برنامه سوالات (round-robin, validationدرج) →
هر سوال یک‌بار → POST answer → antiCheat events →
تمام → scoring → report → /p/:token/done → center/reports
```

### 3.3 انطباق‌پذیری
```
baseline: min_per_factor (20) از هر بانک → α هر پارامتر
α < threshold (0.75) → ذخایر آن پارامتر (تا max_per_factor 50)
validation failures → ذخایر اعتبارسنجی
حداکثر: max_per_factor, total_max
```

## 4. دیتابیس (جدول‌ها)
```
users, centers, packages, center_packages, tests, factors,
items, patients, exam_sessions, session_events, session_answers,
reports, settings, install_meta
```

## 5. امنیت
- bcrypt (cost 10), prepared statements, escape اوتمات EJS
- Cookie: httpOnly, SameSite=Lax, signed
- CSRF token می‌ین state
- RBAC + owner check (ایزولاسیون مراکز در middleware)
- headers: X-Content-Type-Options, X-Frame-Options, Referrer-Policy
- حد login attempts، توکن نشست one-time/انقضا

## 6. سپرده‌گذاری (Deployment)
- cPanel → Setup Node.js App → Entry: server.js → Port 7000
- Upload zip → Installer wizard → منتهی به login
- بدون SSH

## 7. گسترش (Roadmap)
- درگاه پرداخت (زرین‌پل/فوالد)
- وب‌کم و دوربین برای عیب‌یابی
- IRT و تحلیل پیشرفته سوال
- چندزبانه
- نوتیفیکشن ایمیل
