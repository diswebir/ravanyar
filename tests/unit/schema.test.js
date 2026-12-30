'use strict';
/**
 * بررسی ایستای اسکیمای پایگاه‌داده: هر جدول مربوط به مرکز باید ستون center_id داشته باشد.
 * این تست جلوی افزودن جدول جدید بدون جداسازی مرکزها را می‌گیرد.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { MIGRATIONS } = require('../../src/migrations');

const GLOBAL_TABLES = new Set(['schema_migrations', 'packages', 'centers', 'users', 'sessions']);

function tables() {
  const out = {};
  for (const m of MIGRATIONS) {
    for (const sql of m.statements) {
      const match = sql.match(/CREATE TABLE IF NOT EXISTS (\w+)/);
      if (match) out[match[1]] = sql;
    }
  }
  return out;
}

test('هر جدول مرکزی ستون center_id دارد', () => {
  for (const [name, sql] of Object.entries(tables())) {
    if (GLOBAL_TABLES.has(name)) continue;
    if (name === 'audit_logs') {
      assert.match(sql, /center_id INT UNSIGNED NULL/, 'audit_logs باید center_id تهی‌پذیر داشته باشد');
      continue;
    }
    assert.match(sql, /center_id INT UNSIGNED NOT NULL/, `جدول ${name} باید center_id داشته باشد`);
  }
});

test('کلید خارجی‌ها هنگام حذف مرکز پاکیزگی دارند (بدون حذف آبشاری ناخواسته‌ی مرکز)', () => {
  const t = tables();
  assert.match(t.participants, /REFERENCES centers\(id\)/);
  assert.match(t.attempts, /ON DELETE CASCADE/);
  assert.match(t.answers, /ON DELETE CASCADE/);
});

test('شماره‌ی مهاجرت‌ها یکتا و صعودی هستند', () => {
  const versions = MIGRATIONS.map((m) => m.version);
  assert.deepEqual(versions, [...versions].sort((a, b) => a - b));
  assert.equal(new Set(versions).size, versions.length);
});

test('پرانتزها و بک‌تیک‌های هر دستور DDL متوازن هستند', () => {
  for (const m of MIGRATIONS) {
    for (const sql of m.statements) {
      const open = (sql.match(/\(/g) || []).length;
      const close = (sql.match(/\)/g) || []).length;
      assert.equal(open, close, `پرانتز نامتوازن: ${sql.slice(0, 60)}`);
      assert.equal((sql.match(/`/g) || []).length % 2, 0);
    }
  }
});
