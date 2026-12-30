'use strict';
/**
 * سؤال‌های کنترل اعتبار (سنجش دقت و صداقت پاسخ‌ها).
 * - infrequency: گزاره‌هایی که تقریباً هیچ‌کس نمی‌تواند با «درست» موافقت کند؛ موافقت یعنی بی‌دقتی یا پاسخ تصادفی.
 * - consistency: دو گزاره‌ی هم‌معنا با جهت مخالف؛ پاسخ‌های هم‌زمان «خیلی درست» یا «خیلی نادرست» ناسازگاری است.
 * ترتیب آیتم‌ها در VALIDITY_ORDER مشخص است و در طول آزمون بین سؤال‌های اصلی پخش می‌شوند.
 */
const items = [
  { id: 'V-I1', kind: 'infrequency', text: 'من هرگز غذا نمی‌خورم.' },
  { id: 'V-C1a', kind: 'consistency', pair: 'C1', text: 'معمولاً کارهایم را سر وقت انجام می‌دهم.' },
  { id: 'V-I2', kind: 'infrequency', text: 'من هرگز آب نمی‌نوشم.' },
  { id: 'V-C1b', kind: 'consistency', pair: 'C1', text: 'معمولاً کارهایم را دیر انجام می‌دهم.' },
  { id: 'V-C2a', kind: 'consistency', pair: 'C2', text: 'دوست دارم با آدم‌های زیادی باشم.' },
  { id: 'V-I3', kind: 'infrequency', text: 'من هرگز به خواب نمی‌روم.' },
  { id: 'V-C2b', kind: 'consistency', pair: 'C2', text: 'دوست دارم بیشتر وقتم را تنها باشم.' },
  { id: 'V-C3a', kind: 'consistency', pair: 'C3', text: 'همیشه به احساس دیگران اهمیت می‌دهم.' },
  { id: 'V-C3b', kind: 'consistency', pair: 'C3', text: 'به احساس دیگران اهمیتی نمی‌دهم.' },
];

const VALIDITY_ORDER = items.map((i) => i.id);

module.exports = { VALIDITY_ORDER, validityItems: items };
