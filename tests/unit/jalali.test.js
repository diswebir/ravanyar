'use strict';

/**
 * زمان و تاریخ شمسی — منطقه نمایش تهران، مستقل از ساعت محلی سرور
 */

const test = require('node:test');
const assert = require('node:assert');

const jalali = require('../../src/lib/jalali');

/** اجرای fn با منطقه زمانی دلخواه (Node از تغییر TZ در حین اجرا پشتیبانی می‌کند) */
function withTz(tz, fn) {
  const prev = process.env.TZ;
  process.env.TZ = tz;
  try {
    return fn();
  } finally {
    if (prev === undefined) delete process.env.TZ;
    else process.env.TZ = prev;
  }
}

test('زمان ذخیره‌شده (UTC) به وقت تهران نمایش داده می‌شود', () => {
  // 22:30 UTC = 02:00 تهران روز بعد = ۲۳ آذر ۱۴۰۵
  for (const tz of ['UTC', 'America/Los_Angeles', 'Asia/Tehran', 'Asia/Tokyo']) {
    withTz(tz, () => {
      assert.strictEqual(jalali.formatJalaliDateTime('2026-12-13 22:30:00'), '۱۴۰۵/۰۹/۲۳ - ۰۲:۰۰', `TZ=${tz}`);
      assert.strictEqual(jalali.formatJalali('2026-12-13 22:30:00', { time: true }), '۱۴۰۵/۰۹/۲۳ ساعت ۰۲:۰۰', `TZ=${tz}`);
    });
  }
});

test('روز شمسی و میلادی وقت تهران درست است (نزدیک نیمه‌شب)', () => {
  assert.strictEqual(jalali.tehranDate('2026-12-13 21:00:00'), '2026-12-14', '00:30 تهران روز بعد');
  assert.strictEqual(jalali.tehranDate('2026-12-13 20:00:00'), '2026-12-13', '23:30 تهران همان روز');
  assert.strictEqual(jalali.TEHRAN_OFFSET_MINUTES, 210);
});

test('تاریخ تولد (فقط روز) بدون جابجایی روز نمایش داده می‌شود', () => {
  for (const tz of ['UTC', 'America/New_York', 'Asia/Tehran']) {
    withTz(tz, () => {
      assert.strictEqual(jalali.formatJalali('1992-04-10'), '۱۳۷۱/۰۱/۲۱', `TZ=${tz}`);
    });
  }
});

test('ورودی نامعتبر و خالی', () => {
  assert.strictEqual(jalali.formatJalali(null), '—');
  assert.strictEqual(jalali.formatJalaliDateTime('not-a-date'), '—');
  assert.strictEqual(jalali.toJalali(''), null);
});
