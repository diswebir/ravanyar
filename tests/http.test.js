'use strict';
/**
 * tests/http.test.js — تست یکپارچۀ سامانه روی سرویس واقعی.
 *
 * یک نمونه Express روی پورت تصادفی با درایر فایل و پوشهۀ داده موقت روشن می‌شود؛
 * سناریو از ویزارد نصب شروع می‌شود و تا صدور گزارش و صفحه عمومی گزارش ادامه می‌یابد.
 * (تست‌های واحد موتور در فایل‌های دیگر هستند؛ این فایل «سیم‌کشی» را بررسی می‌کند.)
 *
 * ترتیب اجرا مهم است: node:test توابع هم‌سطح را به‌صورت tuần‌وار اجرا می‌کند و
 * شناسه‌ها در شیء S بین تست‌ها رد و بدل می‌شوند.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const helpers = require('./helpers/http');

const S = {}; // state مشترک: پایگاه، شناسه‌ها، کلاینت‌ها

test.before(async () => {
  S.env = await helpers.start('razi-http');
  S.anon = S.env.http;
});
test.after(async () => {
  if (S.env) await S.env.close();
});

// ---------------------------------------------------------------- ۱) پیش از نصب
test('۱) پیش از نصب: سلامت، درِ ویزارد و بستن پنل‌ها', async () => {
  const h = await S.anon.get('/api/health');
  assert.equal(h.status, 200);
  assert.equal(h.data.ok, true);
  assert.equal(h.data.installed, false);

  const st = await S.anon.get('/install/status');
  assert.equal(st.data.installed, false);

  // پنل‌ها تا نصب کامل به ویزارد هدایت می‌شوند
  const g = await S.anon.get('/super/');
  assert.equal(g.status, 302);
  assert.match(g.headers.get('location') || '', /\/install/);

  // API بدون احراز هویت بسته است
  assert.equal(await S.anon.status('/api/super/overview'), 401);
  assert.equal(await S.anon.status('/api/center/overview'), 401);
});

// ---------------------------------------------------------------- ۲) ویزارد نصب
test('۲) ویزارد نصب: آزمایش اتصال و نصب فایل‌درایر', async () => {
  const dry = await S.anon.post('/install/test', { driver: 'file' });
  assert.equal(dry.data.ok, true, 'آزمایش درایر فایل باید موفق باشد');

  const run = await helpers.install(S.anon, { admin_user: 'rootadmin', admin_pass: 'Razi@Root#2026' });
  assert.equal(run.status, 200);
  assert.equal(run.data.ok, true, JSON.stringify(run.data));
  S.admin = { user: run.admin_user, pass: run.admin_pass };

  const after = await S.anon.get('/install/status');
  assert.equal(after.data.installed, true);

  // نصب دوباره باید رد شود
  const again = await S.anon.post('/install/run', { driver: 'file', admin_user: 'hacker1', admin_pass: 'Razi@Hacker#2026' });
  assert.equal(again.status, 409);

  // فایل‌های محافظ داخل پوشه داده
  assert.ok(fs.existsSync(path.join(S.env.dir, '.htaccess')), 'فایل محافظ data/.htaccess ساخته نشد');

  // ورود با رمز نادرست و سپس درست
  const bad = await S.anon.post('/api/auth/login', { username: 'rootadmin', password: 'nope-nope-nope' });
  assert.equal(bad.status, 401);
  S.super = S.env.http;
  const me0 = await S.super.post('/api/auth/login', { username: 'rootadmin', password: 'Razi@Root#2026' });
  assert.equal(me0.data.ok, true);
  assert.equal(me0.data.user.role, 'super_admin');
  assert.ok(me0.data.csrf, 'کوکی CSRF در نشست صادر نشد');
});

// ---------------------------------------------------------------- ۳) بسته‌ها و سهمیه
test('۳) بسته، مرکز و سهمیه‌ها (مشتریان/پرسنل/اعتبار)', async () => {
  const tiny = await S.super.post('/api/super/packages', {
    code: 'TINY', name: 'تینی', price: 1000, duration_days: 365,
    max_clients: 1, max_assessments: 1, max_staff: 1,
    features: { forms: ['adaptive'], qr: true, reports: true },
  });
  assert.equal(tiny.data.ok, true, JSON.stringify(tiny.data));
  S.tinyPkg = tiny.data.id;

  const c1 = await S.super.post('/api/super/centers', { name: 'مرکز یک', city: 'tehran', package_id: S.tinyPkg });
  assert.equal(c1.data.ok, true);
  S.tinyCenter = c1.data.id;

  const st = await S.super.post('/api/super/users', {
    center_id: S.tinyCenter, username: 'tinystaff', role: 'staff', password: 'Razi@Tiny#2026', display_name: 'منشی یک',
  });
  assert.equal(st.data.ok, true, JSON.stringify(st.data));
  S.tinyStaff = { user: 'tinystaff', pass: 'Razi@Tiny#2026' };

  // سقف پرسنل
  const st2 = await S.super.post('/api/super/users', {
    center_id: S.tinyCenter, username: 'tinystaff2', role: 'staff', password: 'Razi@Tiny#2026',
  });
  assert.equal(st2.status, 409);
  assert.match(st2.data.error, /سقف/);

  // مرکز با بسته نامعتبر
  const bad = await S.super.post('/api/super/centers', { name: 'بی‌بسته', city: 'x' });
  assert.equal(bad.status, 422);

  // مرکز دوم (PRO) برای سنجش ایزولاسیون
  const pk = await S.super.get('/api/super/packages');
  S.proPkg = pk.data.rows.find((p) => p.code === 'PRO').id;
  S.clinPkg = pk.data.rows.find((p) => p.code === 'CLINIC').id;
  const c2 = await S.super.post('/api/super/centers', { name: 'مرکز دو', city: 'karaj', package_id: S.proPkg });
  S.proCenter = c2.data.id;
  await S.super.post('/api/super/users', { center_id: S.proCenter, username: 'proadmin', role: 'center_admin', password: 'Razi@Pro#2026', display_name: 'مدیر دو' });
  await S.super.post('/api/super/users', { center_id: S.proCenter, username: 'prostaff', role: 'staff', password: 'Razi@ProS#2026', display_name: 'منشی دو' });

  S.centerAdmin = S.env.http.fork();
  await helpers.login(S.centerAdmin, 'proadmin', 'Razi@Pro#2026');
  S.staff = S.env.http.fork();
  await helpers.login(S.staff, 'prostaff', 'Razi@ProS#2026');

  // مراجع در مرکز سهمیه‌دار: اولی موفق، دومی رد
  S.tinyStaffHttp = S.env.http.fork();
  await helpers.login(S.tinyStaffHttp, 'tinystaff', 'Razi@Tiny#2026');
  const cl1 = await S.tinyStaffHttp.post('/api/center/clients', { first_name: 'اولی', last_name: 'مراجع', national_id: '0013547895', birth_date: '1373-04-01', gender: 'f' });
  assert.equal(cl1.data.ok, true, JSON.stringify(cl1.data));
  S.tinyClient = cl1.data.id;
  const cl2 = await S.tinyStaffHttp.post('/api/center/clients', { first_name: 'دومی', last_name: 'مراجع', national_id: '0492866694', birth_date: '1370-01-01', gender: 'm' });
  assert.equal(cl2.status, 409);
  assert.match(cl2.data.error, /سقف مراجعان/);
});

// ---------------------------------------------------------------- ۴) ایزولاسیون مستأجرها
test('۴) ایزولاسیون: پرسنل هر مرکز فقط داده مرکز خودش را می‌بیند', async () => {
  const own = await S.staff.get('/api/center/clients');
  assert.equal(own.data.ok, true);
  const ownNames = own.data.rows.map((r) => r.first_name);
  assert.ok(!ownNames.includes('اولی'), 'مراجع مرکز دیگر نشت کرده است');

  // دسترسی مستقیم به مراجع مرکز دیگر → ۴۰۴ (نه ۲۰۰)
  assert.equal(await S.staff.status('/api/center/clients/' + S.tinyClient), 404);

  // پرسنل مرکز، سوپر‌پنل را نمی‌بیند
  assert.equal(await S.staff.status('/api/super/overview'), 403);

  // کوئری با center_id جعلی برای پرسنل اثر ندارد
  const peek = await S.staff.get('/api/center/clients?center_id=' + S.tinyCenter);
  assert.equal(peek.data.ok, true);
  assert.ok(!peek.data.rows.map((r) => r.first_name).includes('اولی'), 'center_id پرسنل نادیده گرفته نشد');

  // بدون CSRF → ۴۰۳
  const noCsrf = await fetch(S.env.base + '/api/center/clients', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: [...S.staff.cookies].map(([k, v]) => k + '=' + v).join('; ') },
    body: JSON.stringify({ first_name: 'بی‌', last_name: 'توکن', gender: 'm' }),
  });
  assert.equal(noCsrf.status, 403);

  // سوپر‌پنل نمی‌تواند با نام کاربری پرسنل وارد شود
  const wrongRole = await S.env.http.fork().post('/api/auth/login', { username: 'prostaff', password: 'Razi@ProS#2026' });
  assert.equal(wrongRole.data.ok, true); // ورود مجاز است، اما دسترسی نه (تست بالاش)
});

// ---------------------------------------------------------------- ۵) تنظیمات مرکز
test('۵) تنظیمات: به‌روزرسانی جزئی، اعتبارسنجی و محدودیت بسته', async () => {
  // پیش‌فرض‌ها
  const s0 = await S.centerAdmin.get('/api/center/settings');
  assert.equal(s0.data.ok, true);
  assert.equal(s0.data.settings.strict_anti_cheat, true);
  assert.equal(s0.data.can_edit, true);
  const forms = s0.data.forms.map((f) => f.code);
  assert.ok(forms.includes('adaptive') && !forms.includes('adaptive-precise'), 'فرم‌ها باید با بسته PRO هم‌خوان باشند: ' + forms.join(','));

  // تغییر یک کلید نباید بقیه را ریست کند
  const p1 = await S.centerAdmin.patch('/api/center/settings', { settings: { exam_minutes: 90 } });
  assert.equal(p1.data.ok, true);
  assert.equal(p1.data.settings.exam_minutes, 90);
  assert.equal(p1.data.settings.strict_anti_cheat, true, 'کلیدهای دیگر حفظ نشدند');

  // فرم بیرون از بسته
  const p2 = await S.centerAdmin.patch('/api/center/settings', { settings: { default_form: 'adaptive-precise' } });
  assert.equal(p2.status, 422);
  assert.match(p2.data.error, /بسته/);

  // مقدار غیرعددی
  const p3 = await S.centerAdmin.patch('/api/center/settings', { settings: { min_item_ms: 'خیلی' } });
  assert.equal(p3.status, 422);

  // پیکان بیرون از بازه → محدود می‌شود، نه NaN
  const p4 = await S.centerAdmin.patch('/api/center/settings', { settings: { exam_minutes: 9999 } });
  assert.equal(p4.data.ok, true);
  assert.equal(p4.data.settings.exam_minutes, 180);

  // کلیدهای سهمیه/بسته از مسیر تنظیمات مرکز اثر ندارند
  const p5 = await S.centerAdmin.patch('/api/center/settings', { settings: { credits: 9999, max_clients: 99, package_id: S.clinPkg } });
  assert.equal(p5.status, 422, 'نباید هیچ تنظیم معتبری در این بدنه باشد');
  const ov = await S.centerAdmin.get('/api/center/overview');
  assert.equal(ov.data.center.package_id, S.proPkg, 'بسته مرکز تغییر کرده است!');

  // کارمند معمولی: فقط خواندن
  const byStaff = await S.staff.get('/api/center/settings');
  assert.equal(byStaff.data.ok, true);
  assert.equal(byStaff.data.can_edit, false);
  assert.equal((await S.staff.patch('/api/center/settings', { settings: { exam_minutes: 20 } })).status, 403);

  // ویزارد سوپر هم باید ادغام جزئی را رعایت کند
  const sup = await S.super.patch('/api/super/centers/' + S.proCenter, { settings: { show_report_to_client: true } });
  assert.equal(sup.data.ok, true);
  const back = await S.centerAdmin.get('/api/center/settings');
  assert.equal(back.data.settings.show_report_to_client, true);
  assert.equal(back.data.settings.exam_minutes, 180, 'تنظیمات قبلی مرکز نباید ریست می‌شد');

  // فرم نامعتبر از مسیر سوپر
  const badForm = await S.super.patch('/api/super/centers/' + S.proCenter, { settings: { default_form: 'whatever' } });
  assert.equal(badForm.status, 422);
});

// ---------------------------------------------------------------- ۶) پرسنل خودخدماتی
test('۶) پرسنل مرکز: ساخت، ویرایش، محدودیت نقش و ایزولاسیون', async () => {
  const list0 = await S.centerAdmin.get('/api/center/staff');
  assert.equal(list0.data.ok, true);
  assert.equal(list0.data.rows.length, 2);
  assert.equal(list0.data.rows[0].pass_hash, undefined, 'هش رمز نباید در پاسخ باشد');
  assert.equal(list0.data.rows[0].username, 'proadmin');

  // بدون رمز → رمز قوی خودکار
  const auto = await S.centerAdmin.post('/api/center/staff', { username: 'clerk.auto', role: 'staff', display_name: 'منشی خودکار' });
  assert.equal(auto.data.ok, true, JSON.stringify(auto.data));
  assert.ok(auto.data.generated_password && auto.data.generated_password.length >= 12, 'رمز خودکار تولید نشد');
  S.clerkId = auto.data.id;
  const canLogin = await S.env.http.fork().post('/api/auth/login', { username: 'clerk.auto', password: auto.data.generated_password });
  assert.equal(canLogin.data.ok, true, 'رمز خودکار قابل ورود نیست');
  assert.equal(canLogin.data.user.must_change, true, 'پرچم تغییر رمز اجباری تنظیم نشده');

  // نام کاربری تکراری (پیش از بررسی سهمیه رد می‌شود)
  const dup = await S.centerAdmin.post('/api/center/staff', { username: 'clerk.auto', role: 'staff', password: 'Razi@Clerk#2026' });
  assert.equal(dup.status, 422);

  // ارتقای نقش ممنوع
  const esc = await S.centerAdmin.post('/api/center/staff', { username: 'sneaky1', role: 'super_admin', password: 'Razi@Clerk#2026' });
  assert.equal(esc.status, 422);

  // سهمیه پرسنل بسته PRO (سه کاربر): افزودن چهارمین رد می‌شود
  const over = await S.centerAdmin.post('/api/center/staff', { username: 'clerk.fourth', role: 'staff', password: 'Razi@Clerk#2026' });
  assert.equal(over.status, 409);
  assert.match(over.data.error, /سقف پرسنل/);

  // غیرفعال کردن + فعال‌سازی مجدد
  const off = await S.centerAdmin.patch('/api/center/staff/' + S.clerkId, { status: 'disabled' });
  assert.equal(off.data.ok, true);
  const on = await S.centerAdmin.patch('/api/center/staff/' + S.clerkId, { status: 'active', display_name: 'منشی ویرایش‌شده' });
  assert.equal(on.data.ok, true);

  // کاربر مرکز دیگر برای من قابل دیدن/ویرایش نیست
  const other = await S.super.get('/api/super/users');
  const tinyUserId = other.data.rows.find((u) => u.username === 'tinystaff').id;
  assert.equal(await S.centerAdmin.status('/api/center/staff/' + tinyUserId), 404);

  // کارمند معمولی نمی‌تواند پرسنل بسازد
  assert.equal((await S.staff.post('/api/center/staff', { username: 'selfmade', role: 'staff', password: 'Razi@Self#2026' })).status, 403);

  // حساب غیرفعال نمی‌تواند وارد شود
  await S.centerAdmin.patch('/api/center/staff/' + S.clerkId, { status: 'disabled' });
  const disabledLogin = await S.env.http.fork().post('/api/auth/login', { username: 'clerk.auto', password: auto.data.generated_password });
  assert.notEqual(disabledLogin.data.ok, true, 'حساب غیرفعال توانست وارد شود');
});

// ---------------------------------------------------------------- ۷) ایمپورت بانک
test('۷) ایمپورت بانک سوال: ردیف خراب نباید کل فایل را باطل کند', async () => {
  const tests = await S.super.get('/api/super/tests');
  const testId = tests.data.rows[0].id;

  const csv = [
    'code,domain,facet,text,a,b',
    'IMPX1,N,N1,متن سالم نخست برای بررسی ایمپورت,1.2,0.1',
    'IMPX1,E,E1,کد تکراری در همین فایل,1.2,0.1',
    ',N,N2,ردیف بی‌کد,1.2,0.1',
    'IMPX2,,,ردیف بی‌دامنه و بی‌فست,1.2,0.1',
    'IMPX3,,O3,دامنه از فست استنتاج می‌شود,1.4,-0.3',
  ].join('\n');
  const r = await S.super.post('/api/super/tests/' + testId + '/items/import', { csv });
  assert.equal(r.data.ok, true, JSON.stringify(r.data));
  assert.equal(r.data.added, 2, JSON.stringify(r.data));
  assert.equal(r.data.invalid, 3, JSON.stringify(r.data));
  assert.ok(r.data.errors.every((e) => e.row >= 2 && e.reason), 'خطاها باید شماره ردیف و دلیل داشته باشند');
  assert.ok(r.data.errors.some((e) => /تکراری/.test(e.reason)), 'ردیف تکراری شناسایی نشد');

  // فایل فقط سرستون
  const head = await S.super.post('/api/super/tests/' + testId + '/items/import', { csv: 'code,domain,facet,text\n' });
  assert.equal(head.status, 422);

  // همه ردیف‌ها خراب
  const allBad = await S.super.post('/api/super/tests/' + testId + '/items/import', { csv: 'code,domain,facet,text\nX1,Q,Q9,متن\n' });
  assert.equal(allBad.status, 422);
  assert.match(allBad.data.error, /ردیف/);

  // پاک‌سازی: آیتم‌های آزمایشی بازنشسته شوند تا بانک دست‌نخورده بماند
  const items = await S.super.get('/api/super/tests/' + testId + '/items?q=IMPX');
  const codes = items.data.rows.filter((x) => /^IMPX/.test(x.code));
  assert.equal(codes.length, 2, 'آیتم‌های ایمپورت‌شده پیدا نشدند');
  for (const it of codes) assert.equal((await S.super.patch('/api/super/items/' + it.id, { status: 'retired' })).data.ok, true);
  const q2 = await S.super.get('/api/super/tests/' + testId + '/items?q=IMPX');
  assert.equal(q2.data.rows.filter((x) => x.code === 'IMPX1' && x.status === 'active').length, 0);
});

// ---------------------------------------------------------------- ۸) صدور QR و چرخه نشست
test('۸) صدور QR، مهلت، و صدور مجدد (ابطال توکن قبلی)', async () => {
  const cli = await S.staff.post('/api/center/clients', { first_name: 'شیدا', last_name: 'کاظمی', national_id: '0013547895', birth_date: '1373-04-01', gender: 'f', mobile: '09120000000' });
  assert.equal(cli.data.ok, true, JSON.stringify(cli.data));
  S.client1 = cli.data.id;
  const ov = await S.staff.get('/api/center/overview');
  assert.ok(ov.data.tests.length, 'بسته آزمونی برای این مرکز ندارد');
  S.testId = ov.data.tests[0].id;

  const iss = await S.staff.post('/api/center/sessions/issue', { client_id: S.client1, test_id: S.testId, form_code: 'adaptive', generate_pin: true, ttl_minutes: 45 });
  assert.equal(iss.data.ok, true, JSON.stringify(iss.data));
  assert.match(iss.data.qr_svg, /^<svg/);
  assert.match(String(iss.data.pin), /^\d{4}$/);
  assert.ok(iss.data.url.endsWith(iss.data.token));
  S.s1 = { id: iss.data.id, token: iss.data.token };

  // مراجع ناشناس با توکن نامعتبر
  assert.equal((await S.anon.get('/api/client/session?token=nonexistent000')).status, 404);

  // صدور مجدد → توکن کهنه باطل می‌شود
  const re = await S.staff.post('/api/center/sessions/' + S.s1.id + '/reissue', {});
  assert.equal(re.data.ok, true);
  assert.notEqual(re.data.token, S.s1.token);
  S.s1.token = re.data.token;
  S.s1.pin = re.data.pin;
  const old = await S.env.http.fork().get('/api/client/session?token=' + iss.data.token);
  assert.equal(old.status, 404, 'توکن باطل‌شده همچنان زنده است');
  const now = await S.env.http.fork().get('/api/client/session?token=' + S.s1.token);
  assert.equal(now.data.ok, true);
  assert.equal(now.data.needs_pin, true, 'پس از صدور مجدد، رمز چهاررقمی لازم است');
});

// ---------------------------------------------------------------- ۹) آزمون تطبیقی کامل
test('۹) آزمون تطبیقی: ثبت‌نام، پاسخ‌دهی، و پایان', async () => {
  const cl = S.env.http.fork(); // مرورگر مراجع
  await cl.get('/api/client/session?token=' + S.s1.token);

  // رمز اشتباه → ۴۰۱
  const wrong = await cl.post('/api/client/enroll', { token: S.s1.token, first_name: 'شیدا', last_name: 'کاظمی', national_id: '0013547895', birth_date: '1373-04-01', gender: 'f', consent: true, pin: '1234' });
  assert.equal(wrong.status, 401);

  const en = await cl.post('/api/client/enroll', { token: S.s1.token, first_name: 'شیدا', last_name: 'کاظمی', national_id: '0013547895', birth_date: '1373-04-01', gender: 'f', consent: true, pin: S.s1.pin });
  assert.equal(en.data.ok, true, JSON.stringify(en.data));

  const st = await cl.post('/api/client/start', { token: S.s1.token });
  assert.equal(st.data.ok, true);

  // پاسخ خارج از ترتیب / کد نامعتبر → ۴۰۹ نه ۵۰۰
  assert.equal((await cl.post('/api/client/answer', { token: S.s1.token, code: 'ZZZ9', value: 2, rt: 2000 })).status, 409);

  const run = await helpers.runExam(cl, S.s1.token, { bias: 3 });
  assert.ok(run.done, 'آزمون کامل نشد: ' + JSON.stringify(run).slice(0, 200));
  assert.ok(run.asked >= 40, 'تعداد آیتم‌ها غیرعادی است: ' + run.asked);
  S.asked = run.asked;

  // پایان مجدد → ۴۰۹ (قبلاً ثبت شده)
  const fin2 = await cl.post('/api/client/finish', { token: S.s1.token, elapsed_ms: 1500000 });
  assert.equal(fin2.status, 409);
  S.examClient = cl;

  // دامنه‌ها پشت سر هم تکرار نشوند (ضدخستگی/ضدکپی)
  const det = await S.staff.get('/api/center/sessions/' + S.s1.id);
  assert.equal(det.data.ok, true);
  assert.equal(det.data.session.status, 'submitted');
  const seq = det.data.answers.map((a) => a.domain);
  let adj = 0;
  for (let i = 1; i < seq.length; i++) if (seq[i] && seq[i] === seq[i - 1]) adj++;
  assert.ok(adj / seq.length < 0.25, 'توالی دامنه‌ها یکنواخت است: ' + adj + '/' + seq.length);
  S.session1 = det.data.session;
});

// ---------------------------------------------------------------- ۱۰) گزارش
test('۱۰) گزارش: ساختار، چاپ، و گیت نمایش به مراجع', async () => {
  // پیش از تکمیل، گزارش صادر/ذخیره نمی‌شود
  const open1 = await S.staff.post('/api/center/sessions/issue', { client_id: S.client1, test_id: S.testId, form_code: 'adaptive-fast', generate_pin: true });
  assert.equal(open1.data.ok, true);
  S.open1 = open1.data.id;
  const early = await S.staff.get('/api/center/sessions/' + S.open1 + '/report.json');
  assert.equal(early.status, 409, 'گزارش جلسۀ ناتمام صادر شد');
  assert.match(early.data.error, /تکمیل‌شده/);
  // پیش‌نمایش سوپر نباید کد رسمی بسازد یا ذخیره کند
  const prev = await S.super.get('/api/super/sessions/' + S.open1 + '/report?format=json');
  assert.equal(prev.data.ok, true);
  assert.equal(prev.data.preview, true);
  assert.equal(prev.data.code, null);
  const repNone = await S.staff.get('/api/center/sessions/' + S.open1 + '/report.json');
  assert.equal(repNone.status, 409, 'پیش‌نمایش سوپر به گزارش رسمی تبدیل شد');

  const rep = await S.staff.get('/api/center/sessions/' + S.s1.id + '/report.json');
  assert.equal(rep.data.ok, true, JSON.stringify(rep.data).slice(0, 200));
  const p = rep.data.payload;
  assert.equal(Object.keys(p.facets).length, 30, 'تعداد فست‌ها');
  assert.ok(p.items.length > 20, 'پیوست آیتم‌ها کوتاه است: ' + p.items.length);
  assert.equal(p.items.length, S.asked, 'پیوست باید با تعداد آیتم‌های پرسیده‌شده برابر باشد');
  assert.equal(p.narrative.length, 5, 'روایت پنج‌گانه نیست');
  for (const n of p.narrative) {
    assert.ok(n.definition && n.definition.length > 30, 'تعریف دامنه ' + n.code + ' خالی است');
    assert.ok(n.headline && n.summary && n.summary.length > 60, 'تحلیل دامنه ' + n.code + ' کامل نیست');
    assert.ok(Array.isArray(n.tips) && n.tips.length >= 2, 'راهکار دامنه ' + n.code + ' کم است');
  }
  assert.ok(p.recommendations.length >= 2 && p.recommendations.every((r) => ['low', 'med', 'high'].includes(r.p)));
  assert.ok(p.table.every((t) => ['VL', 'L', 'AV', 'H', 'VH'].includes(t.band) && t.band_label), 'بند گزارش کامل نیست');
  assert.ok(p.validity && typeof p.validity.score === 'number');
  assert.match(rep.data.code, /^[A-Z0-9]{6,}$/);
  S.reportCode = rep.data.code;

  const html = await S.staff.get('/api/center/sessions/' + S.s1.id + '/report');
  assert.equal(html.status, 200);
  const doc = String(html.text);
  assert.match(doc, /<!doctype html>/i);
  assert.match(doc, /dir="rtl"/);
  assert.ok(!/<script/i.test(doc), 'گزارش نباید اسکریپت داشته باشد');
  assert.ok(!/<link[^>]+href="https?:/i.test(doc), 'گزارش نباید منبع بیرونی داشته باشد');
  assert.ok(doc.length > 8000, 'حجم گزارش غیرعادی است: ' + doc.length);

  // ---- گیت نمایش گزارش به مراجع (تنظیم مرکز) ----
  await S.centerAdmin.patch('/api/center/settings', { settings: { show_report_to_client: false } });

  // ۱) حالت خاموش: نه API نتیجه، نه صفحۀ عمومی، محتوای گزارش را نشان نمی‌دهد
  const res0 = await S.examClient.get('/api/client/result?token=' + S.s1.token);
  assert.equal(res0.data.ok, true);
  assert.equal(res0.data.show_report, false);
  assert.equal(res0.data.report_code, null, 'کد گزارش پیش از اجازه مرکز فاش شده است');
  const gated = await S.env.http.fork().get('/api/public/report/' + S.reportCode);
  assert.equal(gated.status, 200);
  assert.match(String(gated.data), /در دسترس مراجع نیست/);
  assert.ok(!/class="report"/.test(String(gated.data)), 'بدن گزارش در حالت خاموش فاش شد');

  // ۲) اصالت‌سنجی عمومی همیشه کار می‌کند (تأیید کد، نه افشای محتوا)
  const vf = await S.env.http.fork().get('/api/public/verify?code=' + S.reportCode);
  assert.equal(vf.data.ok, true);
  assert.equal(vf.data.valid, true, JSON.stringify(vf.data));
  assert.equal(vf.data.center, 'مرکز دو');
  assert.equal((await S.env.http.fork().get('/api/public/verify?code=NOTEXIST99')).data.valid, false);

  // ۳) حالت روشن: همان آدرس‌ها گزارش کامل را می‌دهند
  const en = await S.centerAdmin.patch('/api/center/settings', { settings: { show_report_to_client: true } });
  assert.equal(en.data.ok, true);
  const res1 = await S.examClient.get('/api/client/result?token=' + S.s1.token);
  assert.equal(res1.data.show_report, true);
  assert.equal(res1.data.report_code, S.reportCode);
  const pubFull = await S.env.http.fork().get('/api/public/report/' + S.reportCode);
  assert.equal(pubFull.status, 200);
  assert.match(String(pubFull.data), /<!doctype html>/i);
  assert.ok(String(pubFull.data).length > 8000, 'صفحۀ عمومی گزارش کامل نیست: ' + String(pubFull.data).length);
  assert.ok(!/<script/i.test(String(pubFull.data)));
  assert.equal(await S.env.http.fork().status('/api/public/report/ZZZZZZZZ'), 404);
});

// ---------------------------------------------------------------- ۱۱) ابطال و اعتبار
test('۱۱) ابطال جلسه: نشست‌های باز آزاد می‌شوند، تکمیل‌شده نه', async () => {
  const iss = await S.staff.post('/api/center/sessions/issue', { client_id: S.client1, test_id: S.testId, form_code: 'adaptive-fast', generate_pin: true });
  assert.equal(iss.data.ok, true);
  const c = await S.staff.get('/api/center/overview');
  const usedBefore = c.data.credits ? c.data.credits.used + c.data.credits.reserved : null;

  const v = await S.staff.post('/api/center/sessions/' + iss.data.id + '/void', { reason: 'مراجع نیامد' });
  assert.equal(v.data.ok, true, JSON.stringify(v.data));

  // توکن جلسۀ باطل‌شده برای مراجع بسته است
  assert.ok([404, 410].includes((await S.env.http.fork().get('/api/client/session?token=' + iss.data.token)).status));

  // جلسۀ تکمیل‌شده: ابطال برای بازپس‌گیری اعتبار ممکن نیست
  const vs = await S.staff.post('/api/center/sessions/' + S.s1.id + '/void', { reason: 'تلاش برای آزادسازی اعتبار' });
  assert.equal(vs.status, 409);
  assert.match(vs.data.error, /به پایان رسیده/);

  // ابطال دوباره جلسه باطل‌شده
  const v2 = await S.staff.post('/api/center/sessions/' + iss.data.id + '/void', { reason: 'دوباره' });
  assert.equal(v2.status, 409);

  // مانیتورینگ زنده بدون خطا
  const live = await S.staff.get('/api/center/live');
  assert.equal(live.data.ok, true);
  assert.ok(Array.isArray(live.data.sessions) && Array.isArray(live.data.events));

  if (usedBefore != null) {
    const c2 = await S.staff.get('/api/center/overview');
    assert.ok(c2.data.credits.used + c2.data.credits.reserved <= usedBefore, 'اعتبار رزروشده آزاد نشد');
  }
});

// ---------------------------------------------------------------- ۱۲) امنیت و پایش
test('۱۲) قفل حساب پس از تلاش‌های ناموفق + لاگ دسترسی + عیب‌یابی', async () => {
  await S.super.post('/api/super/users', { center_id: S.proCenter, username: 'lockme', role: 'staff', password: 'Razi@Lock#2026', display_name: 'قفل‌شدنی' });
  const anon = S.env.http.fork();
  let last;
  for (let i = 0; i < 6; i++) last = await anon.post('/api/auth/login', { username: 'lockme', password: 'wrong-password-1!' });
  assert.ok([401, 423, 429].includes(last.status), 'وضعیت غیرمنتظره: ' + last.status);
  const okAfterLock = await anon.post('/api/auth/login', { username: 'lockme', password: 'Razi@Lock#2026' });
  assert.notEqual(okAfterLock.data.ok, true, 'با وجود قفل، ورود موفق شد');

  const logs = await S.super.get('/api/super/logs');
  assert.equal(logs.data.ok, true);
  const acts = logs.data.rows.map((x) => x.action);
  for (const a of ['user.create', 'center.create', 'center.settings', 'staff.create', 'items.import', 'session.issue', 'session.void']) {
    assert.ok(acts.includes(a), 'رویداد «' + a + '» در لاگ دسترسی نیست');
  }
  // لاگ نباید هش رمز را ثبت کند
  assert.ok(!JSON.stringify(logs.data.rows).includes('$2'), 'هش رمز در لاگ دسترسی ثبت شده است');

  const dg = await S.super.get('/api/super/system/diagnose');
  assert.equal(dg.data.ok, true);
  assert.equal((dg.data.summary || {}).errors, 0, 'عیب‌یابی خطا دارد: ' + JSON.stringify(dg.data).slice(0, 400));

  // خروج → کوکی پاک و دسترسی بسته
  assert.equal((await S.staff.post('/api/auth/logout', {})).status, 200);
  assert.equal(await S.staff.status('/api/center/overview'), 401);
});

// ---------------------------------------------------------------- ۱۳) ۴۰۴ و مسیرهای شناخته‌نشده
test('۱۳) مسیرهای شناخته‌نشده پاسخ ساختارمند می‌دهند', async () => {
  const nf = await S.super.get('/api/super/definitely-not-here');
  assert.equal(nf.status, 404);
  assert.equal(nf.data.ok, false);
  assert.ok(nf.data.error, 'پیام ۴۰۴ خالی است');

  const page = await S.super.get('/nope-nope');
  assert.equal(page.status, 404);

  // ورودی بد حجم → ۴۱۳/۴۰۰ نه ۵۰۰
  const big = await S.super.post('/api/super/tests/1/items/import', { csv: 'code,domain,facet,text\n' + Array.from({ length: 4200 }, (_, i) => 'BIG' + i + ',N,N1,متن ' + i).join('\n') });
  assert.ok([400, 413, 422].includes(big.status), 'وضعیت غیرمنتظره برای ورودی بزرگ: ' + big.status);
});
