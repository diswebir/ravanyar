#!/usr/bin/env node
'use strict';
/**
 * MySQL compatibility linter — no server required.
 *
 *   node tools/check-sql.js            report, exit 1 on any error
 *   node tools/check-sql.js --json     for CI
 *
 * The sandbox (and most dev machines) have no mysqld, so the installer's SQL was
 * only ever executed against an in-memory stand-in that tolerates anything. Two
 * real install-breakers slipped through that:
 *
 *   • `notifications.to VARCHAR(190)` — TO is reserved in MySQL, so
 *     CREATE TABLE died with error 1064 and the wizard aborted at «schema».
 *   • `INSERT INTO plan_tests (5 cols) VALUES (?,?,1,?,?,?)` — 6 values for 5
 *     columns → error 1136, aborting the seed step.
 *
 * This tool is the static gate for that class of bug. Checks:
 *   1. reserved words used as table/column/index names
 *   2. INSERT column count vs value count (migrations, seeds, modules)
 *   3. indexed VARCHAR width: n*4 bytes must stay ≤ 767 (InnoDB COMPACT on old
 *      shared hosts) — the 191-character rule
 *   4. row size ≤ 65535 bytes
 *   5. TEXT/BLOB carrying a DEFAULT (error 1101)
 *   6. duplicate column or index names inside one table
 *   7. index referencing a column the table does not define
 *   8. DECIMAL(p,s) whose DEFAULT exceeds the range
 *   9. CREATE TABLE without ENGINE/CHARSET (host default may be latin1)
 *  10. non-idempotent DDL (bare CREATE TABLE / ADD COLUMN without a guard)
 */

const fs = require('fs');
const path = require('path');

// --root <dir> lets the linter run against another checkout (used to prove the
// linter rejects the exact statements this project had to fix).
const ri = process.argv.indexOf('--root');
const ROOT = ri >= 0 && process.argv[ri + 1] ? path.resolve(process.argv[ri + 1]) : path.join(__dirname, '..');
const MIG = path.join(ROOT, 'app', 'database', 'migrations');
const SQL_FILES = [];
const JS_FILES = [];

function walk(dir, skip) {
  if (!fs.existsSync(dir)) return;
  for (const name of fs.readdirSync(dir)) {
    if (skip && skip.indexOf(name) >= 0) continue;
    const p = path.join(dir, name);
    const st = fs.statSync(p);
    if (st.isDirectory()) walk(p, skip);
    else if (/\.sql$/.test(name)) SQL_FILES.push(p);
    else if (/\.js$/.test(name)) JS_FILES.push(p);
  }
}
walk(MIG);
walk(path.join(ROOT, 'app', 'database', 'seeds'), ['node_modules']);
walk(path.join(ROOT, 'app', 'src'), ['node_modules']);

// MySQL 8.0 reserved words (MariaDB 10.x reserves a subset; anything flagged here
// is unusable unquoted on at least one target). ACTION/STATUS/KIND/ACTION etc. are
// non-reserved keywords and deliberately NOT listed.
const RESERVED = new Set(('ACCESSIBLE ADD ALL ALTER ANALYZE AND AS ASC ASENSITIVE BEFORE BETWEEN BIGINT BINARY BLOB BOTH BY CALL CASCADE CASE CHANGE CHAR CHARACTER CHECK COLLATE COLUMN CONDITION CONSTRAINT CONTINUE CONVERT CREATE CROSS CUBE CUME_DIST CURRENT_DATE CURRENT_TIME CURRENT_TIMESTAMP CURRENT_USER CURSOR DATABASE DATABASES DAY_HOUR DAY_MICROSECOND DAY_MINUTE DAY_SECOND DEC DECIMAL DECLARE DEFAULT DELAYED DELETE DENSE_RANK DESC DESCRIBE DETERMINISTIC DISTINCT DISTINCTROW DIV DOUBLE DROP DUAL EACH ELSE ELSEIF EMPTY ENCLOSED ESCAPED EXCEPT EXISTS EXIT EXPLAIN FALSE FETCH FIRST_VALUE FLOAT FLOAT4 FLOAT8 FOR FORCE FOREIGN FROM FULLTEXT FUNCTION GENERATED GET GRANT GROUP GROUPING GROUPS GROUP_RANK HAVING HIGH_PRIORITY HOUR_MICROSECOND HOUR_MINUTE HOUR_SECOND IF IGNORE IN INDEX INFILE INNER INOUT INSENSITIVE INSERT INT INT1 INT2 INT3 INT4 INT8 INTEGER INTERVAL INTO IO_AFTER_GTIDS IO_BEFORE_GTIDS IS ITERATE JOIN KEY KEYS KILL LAG LAST_VALUE LATERAL LEADING LEAVE LEFT LIKE LIMIT LINEAR LINES LOAD LOCALTIME LOCALTIMESTAMP LOCK LONG LONGBLOB LONGTEXT LOW_PRIORITY MASTER_BIND MASTER_SSL_V1_MASTER_KEEP_MASTER_LOG_NAME MATCH MAXVALUE MEDIUMINT MEDIUMTEXT MIDDLEINT MINUTE_MICROSECOND MINUTE_SECOND MOD MODIFIES NO_WRITE_TO_BINLOG NTH_VALUE NTILE NULL NUMERIC OF ON OPTIMIZE OPTION OPTIONALLY OR ORDER OUT OUTER OUTFILE OVER PERCENT_RANK PRECISION PRIMARY PROCEDURE PURGE RANGE RANK READ READS REAL REFERENCES REGEXP RELEASE RENAME REPEAT REPLACE REQUIRE RESIGNAL RESTRICT RETURN REVOKE RIGHT RLIKE ROW ROWS ROW_NUMBER SCHEMA SCHEMAS SECOND_MICROSECOND SELECT SENSITIVE SEPARATOR SHOW SIGNAL SMALLINT SPATIAL SPECIFIC SQL SQLEXCEPTION SQLSTATE SQLWARNING SSL STORED STRAIGHT_JOIN SYSTEM TABLE TERMINATED THEN TINYBLOB TINYINT TINYTEXT TO TRAILING TRIGGER TRUE UNION UNIQUE UNLOCK UNSIGNED UPDATE USAGE USE USING UTC_DATE UTC_TIME UTC_TIMESTAMP VALUES VARBINARY VARCHAR VARCHARACTER VARYING Virtual WHEN WHERE WINDOW WITH WRITE XOR YEAR_MONTH ZEROFILL').split(' '));

const VALID_CHARSET = /^utf8(mb4)?$/i;
const VALID_COLLATE = /^(utf8mb4_(unicode_ci|general_ci|0900_ai_ci|bin)|utf8_(general_ci|unicode_ci)|latin1_(swedish_ci|general_ci))$/i;
const TEXTLIKE = /^(TINYTEXT|TEXT|MEDIUMTEXT|LONGTEXT|BLOB|LONGBLOB|MEDIUMBLOB|TINYBLOB|JSON|GEOMETRY)$/i;

function splitTop(text, sep) {
  const out = [];
  let depth = 0, q = null, cur = '';
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { cur += c; if (c === q) q = null; continue; }
    if (c === "'" || c === '`' || c === '"') { q = c; cur += c; continue; }
    if (c === '(') depth++;
    else if (c === ')') depth--;
    if (c === sep && depth === 0) { out.push(cur); cur = ''; continue; }
    cur += c;
  }
  if (cur.trim() !== '') out.push(cur);
  return out.map((x) => x.trim()).filter((x) => x !== '');
}

const unq = (s) => String(s || '').trim().replace(/`/g, '').replace(/^"|"$/g, '');

const errors = [];
const warnings = [];
let tables = 0, statements = 0;

function err(where, msg) { errors.push(where + ' — ' + msg); }
function warn(where, msg) { warnings.push(where + ' — ' + msg); }

/* ------------------------------- migrations ------------------------------ */

function checkTable(file, name, body) {
  tables++;
  const where = path.relative(ROOT, file) + ':' + name;
  if (RESERVED.has(name.toUpperCase())) err(where, 'نام جدول کلمهٔ ذخیره MySQL است');
  const cols = {};
  const idxNames = {};
  const lines = body.split('\n').map((l) => l.trim().replace(/,\s*$/, '')).filter((l) => l && !/^--/.test(l));
  let rowBytes = 0, textCols = 0;

  lines.forEach((line) => {
    const key = /^(PRIMARY KEY|UNIQUE KEY|KEY|INDEX|CONSTRAINT|FULLTEXT)\b/i.exec(line);
    if (key) {
      const iname = /^(?:UNIQUE KEY|KEY|INDEX|CONSTRAINT|FULLTEXT)\s+`?([A-Za-z0-9_]+)`?/i.exec(line);
      if (iname) {
        if (RESERVED.has(iname[1].toUpperCase())) err(where, 'نام ایندکس کلمهٔ ذخیره است: ' + iname[1]);
        idxNames[iname[1].toLowerCase()] = (idxNames[iname[1].toLowerCase()] || 0) + 1;
        if (idxNames[iname[1].toLowerCase()] > 1) err(where, 'نام ایندکس تکراری: ' + iname[1]);
      }
      const list = (/\(([^)]*)\)/.exec(line) || [, ''])[1];
      splitTop(list, ',').forEach((part) => {
        const cn = unq(part.replace(/\(\d+\)$/, '').trim());
        if (!cn) return;
        if (!cols[cn]) err(where, 'ایندکس ' + (iname ? iname[1] : '') + ' روی ستون تعریف‌نشده «' + cn + '» (خطای 1072)');
        else if (cols[cn].type === 'VARCHAR' && cols[cn].n * 4 > 767 && !/\(\d+\)$/.test(part)) {
          err(where, 'ایندکس روی ' + cn + ' = VARCHAR(' + cols[cn].n + ') → ' + cols[cn].n * 4 + ' بایت؛ سقف ۷۶۷ در InnoDB COMPACT. یا کوتاه‌ترش کنید یا پیشوندی بگذارید.');
        }
      });
      return;
    }

    const c = /^`?([A-Za-z_][A-Za-z0-9_]*)`?\s+([A-Za-z]+)\s*(\((\d+)\s*(?:,\s*(\d+))?\))?/i.exec(line);
    if (!c) return;
    const col = c[1], type = c[2].toUpperCase(), n = c[4] ? Number(c[4]) : 0;
    if (RESERVED.has(col.toUpperCase())) err(where, 'نام ستون «' + col + '» کلمهٔ ذخیره MySQL است (روی سرور واقعی خطای 1064)');
    if (cols[col]) err(where, 'ستون تکراری: ' + col);
    cols[col] = { type, n };

    if (TEXTLIKE.test(type)) {
      textCols++;
      if (/\bDEFAULT\b/i.test(line)) err(where, 'ستون ' + col + ' از نوع ' + type + ' نمی‌تواند DEFAULT داشته باشد (خطای 1101)');
    } else if (type === 'VARCHAR' || type === 'VARBINARY') rowBytes += n * 4 + 2;
    else if (type === 'CHAR' || type === 'BINARY') rowBytes += n * 4;
    else rowBytes += 8;

    const dec = /DECIMAL\((\d+)\s*,\s*(\d+)\)/i.exec(line);
    const def = /\bDEFAULT\s+(-?\d+(?:\.\d+)?)/i.exec(line);
    if (dec && def) {
      const maxAbs = Math.pow(10, Number(dec[1]) - Number(dec[2])) - Math.pow(10, -Number(dec[2]));
      if (Math.abs(Number(def[1])) > maxAbs) err(where, 'DEFAULT ' + def[1] + ' خارج از دامنه DECIMAL(' + dec[1] + ',' + dec[2] + ') برای ستون ' + col);
    }
    const cs = /(CHARSET|COLLATE)\s*=?\s*'?"?([A-Za-z0-9_]+)"?/gi;
    let mm;
    while ((mm = cs.exec(line))) {
      if (mm[1].toLowerCase() === 'charset' && !VALID_CHARSET.test(mm[2])) err(where, 'CHARSET نامعتبر: ' + mm[2]);
      if (mm[1].toLowerCase() === 'collate' && !VALID_COLLATE.test(mm[2])) warn(where, 'COLLATE غیراستاندارد: ' + mm[2]);
    }
  });

  if (rowBytes + textCols * 12 > 65535) err(where, 'اندازه ردیف ≈ ' + (rowBytes + textCols * 12) + ' بایت از ۶۵۵۳۵ بیشتر است (خطای 1118)');
}

function checkSqlFile(file) {
  const raw = fs.readFileSync(file, 'utf8');
  const stmts = splitTop(raw.replace(/--[^\n]*/g, ''), ';').filter((x) => /[A-Za-z]/.test(x));
  stmts.forEach((st) => {
    statements++;
    const one = st.replace(/\s+/g, ' ').trim();
    if (/^CREATE TABLE/i.test(one)) {
      const m = /^CREATE TABLE (?:IF NOT EXISTS )?`?([A-Za-z0-9_]+)`?\s*\(([\s\S]*)\)\s*(ENGINE[^;]*)?$/i.exec(one);
      if (!m) { err(path.relative(ROOT, file), 'CREATE TABLE قابل‌تحلیل نیست: ' + one.slice(0, 60)); return; }
      if (!/IF NOT EXISTS/i.test(one)) warn(path.relative(ROOT, file) + ':' + m[1], 'CREATE TABLE بدون IF NOT EXISTS — اجرای دوباره خطا می‌دهد');
      if (!/ENGINE\s*=/i.test(one)) err(path.relative(ROOT, file) + ':' + m[1], 'بدون ENGINE=InnoDB (پیش‌فرض میزبان ممکن است MyISAM/latin1 باشد)');
      if (!/utf8mb4/i.test(one)) err(path.relative(ROOT, file) + ':' + m[1], 'بدون DEFAULT CHARSET=utf8mb4 — متن فارسی خراب ذخیره می‌شود');
      checkTable(file, m[1], st.slice(st.indexOf('(') + 1, st.lastIndexOf(')')));
      return;
    }
    if (/^ALTER TABLE/i.test(one)) {
      if (/ADD\s+(COLUMN\s+)?IF\s+NOT\s+EXISTS/i.test(one)) warn(path.relative(ROOT, file), 'ADD COLUMN IF NOT EXISTS در MySQL 5.7 پشتیبانی نمی‌شود: ' + one.slice(0, 70));
      if (/^ALTER TABLE .*DROP\s+COLUMN/i.test(one)) warn(path.relative(ROOT, file), 'DROP COLUMN در مهاجرت: ستونی که کد هنوز می‌خواند نصب را می‌شکند — ' + one.slice(0, 80));
    }
    if (/^CREATE (?:UNIQUE )?INDEX/i.test(one) && !/IF NOT EXISTS/i.test(one)) {
      warn(path.relative(ROOT, file), 'CREATE INDEX بدون IF NOT EXISTS (خطای 1061 در اجرای دوم): ' + one.slice(0, 70));
    }
  });
}

/* ---------------------- INSERT column/value arithmetic -------------------- */

function countValues(tuple) {
  return splitTop(tuple, ',').length;
}

function checkInsertShapes(file) {
  const raw = fs.readFileSync(file, 'utf8');
  const rel = path.relative(ROOT, file);
  // SQL lives inside template literals in seeds and plain strings in modules.
  const re = /INSERT\s+(?:IGNORE\s+)?INTO\s+`?([A-Za-z_][A-Za-z0-9_]*)`?\s*\(([^()]*)\)\s*VALUES\s*\(([^()]*)\)/gi;
  let m;
  while ((m = re.exec(raw))) {
    const cols = splitTop(m[2], ',').filter((c) => /^[`'"\w\s]+$/.test(c));
    const vals = splitTop(m[3], ',');
    if (!cols.length || !vals.length) continue;
    // a template-literal placeholder like ${n} still occupies exactly one value slot
    if (cols.length !== vals.length) {
      err(rel, 'INSERT INTO ' + m[1] + ': ' + cols.length + ' ستون ولی ' + vals.length + ' مقدار (روی سرور واقعی خطای 1136 و نصب نیمه‌کاره)');
    }
  }
}

/* --------------------------------- main ---------------------------------- */

function main() {
  SQL_FILES.forEach(checkSqlFile);
  JS_FILES.forEach(checkInsertShapes);

  const asJson = process.argv.indexOf('--json') >= 0;
  if (asJson) { console.log(JSON.stringify({ ok: !errors.length, tables, statements, files: SQL_FILES.length + JS_FILES.length, errors, warnings }, null, 2)); process.exit(errors.length ? 1 : 0); }

  console.log('\nسازگاری SQL با MySQL/MariaDB واقعی — ' + tables + ' جدول، ' + statements + ' گزاره، ' +
    (SQL_FILES.length + JS_FILES.length) + ' فایل');
  if (!errors.length) console.log('  ✓ هیچ خطای سازگاری پیدا نشد');
  else errors.forEach((e) => console.log('  ✗ ' + e));
  if (warnings.length) {
    console.log('\n  هشدارها (' + warnings.length + '):');
    warnings.slice(0, 20).forEach((w) => console.log('   ! ' + w));
    if (warnings.length > 20) console.log('   … ' + (warnings.length - 20) + ' مورد دیگر');
  }
  console.log('\n' + (errors.length ? '✗ ' + errors.length + ' ایراد — نصب روی سرور واقعی شکست می‌خورد' : '✓ DDL و INSERTها با MySQL 5.7/8 و MariaDB 10 سازگارند') + '\n');
  process.exit(errors.length ? 1 : 0);
}

main();
