'use strict';
/**
 * تنظیمات تست یکپارچه از متغیرهای محیطی TEST_DB_*.
 * نام دیتابیس باید شامل «test» باشد و قبل از اجرا همه‌ی جداولش پاک می‌شوند؛ از دیتابیس واقعی استفاده نکنید.
 */
function testDbConfig() {
  const e = process.env;
  if (!e.TEST_DB_NAME) return null;
  if (!/test/i.test(e.TEST_DB_NAME)) {
    throw new Error('TEST_DB_NAME باید شامل «test» باشد تا دیتابیس واقعی پاک نشود.');
  }
  return {
    host: e.TEST_DB_HOST || '127.0.0.1',
    port: Number(e.TEST_DB_PORT || 3306),
    user: e.TEST_DB_USER || '',
    password: e.TEST_DB_PASSWORD || '',
    database: e.TEST_DB_NAME,
  };
}

module.exports = { testDbConfig };
