'use strict';
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const db = require('../../src/db');

describe('migrations', () => {
  test('migration files are ordered and named NNN_*.sql', () => {
    const files = db.migrationFiles();
    assert.ok(files.length >= 1);
    files.forEach((f, i) => assert.match(f, new RegExp(`^${String(i + 1).padStart(3, '0')}_[a-z_]+\\.sql$`)));
  });

  test('each migration splits into CREATE statements only', () => {
    const fs = require('node:fs');
    const path = require('node:path');
    for (const f of db.migrationFiles()) {
      const sql = fs.readFileSync(path.join(__dirname, '..', '..', 'migrations', f), 'utf8');
      const stmts = db.splitSql(sql);
      assert.ok(stmts.length > 0);
      for (const s of stmts) assert.match(s, /^CREATE TABLE IF NOT EXISTS /, s.slice(0, 60));
    }
  });

  test('splitSql removes comments and blank statements', () => {
    const out = db.splitSql('-- hi\nCREATE TABLE a (x INT);\n\n-- bye\nCREATE TABLE b (y INT);\n');
    assert.deepEqual(out, ['CREATE TABLE a (x INT)', 'CREATE TABLE b (y INT)']);
  });
});
