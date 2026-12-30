'use strict';
/**
 * A deliberately small in-memory MySQL stand-in, strong enough to execute the
 * installer's real statements: CREATE TABLE (47 files' worth), multi-row
 * INSERT ... ON DUPLICATE KEY UPDATE, UPDATE/DELETE with `col = ?` filters,
 * SELECT COUNT(*), SELECT ... WHERE ... LIMIT, SHOW TABLES, information_schema
 * probes.
 *
 * Why this exists: tests/http-smoke.js pre-seeds its own rows and IGNORES DDL,
 * so the whole schema+seed path of the wizard (`/install/schema`) was never
 * executed by anything. That is how `notifications.to` — a MySQL reserved word
 * that aborts 001_core.sql with error 1064 on a real server — survived review.
 * tools/install-check.js runs the installer against this engine to cover that
 * path, and to prove re-running it stays idempotent.
 *
 * It is NOT a MySQL emulator: unknown constructs are recorded and tolerated, and
 * `tools/check-sql.js` is what enforces real-server compatibility.
 */

const RESERVED = new Set(('ACCESSIBLE ADD ALL ALTER ANALYZE AND AS ASC BETWEEN BIGINT BINARY BLOB BOTH BY CALL CASCADE CASE CHANGE CHAR CHARACTER CHECK COLLATE COLUMN CONDITION CONSTRAINT CONTINUE CONVERT CREATE CROSS CURRENT_TIMESTAMP DATABASE DATABASES DEC DECIMAL DEFAULT DELAYED DELETE DESC DESCRIBE DISTINCT DIV DOUBLE DROP DUAL EACH ELSE ESCAPED EXISTS EXPLAIN FALSE FLOAT FOR FORCE FOREIGN FROM FULLTEXT GRANT GROUP HAVING HIGH_PRIORITY HOUR_MINUTE IF IGNORE IN INDEX INFILE INNER INSERT INT INTEGER INTERVAL INTO IS ITERATE JOIN KEY KEYS KILL LEADING LEAVE LEFT LIKE LIMIT LINES LOAD LOCALTIME LOCK LONG LONGBLOB LONGTEXT LOW_PRIORITY MATCH MEDIUMINT MEDIUMTEXT NOT NULL NUMERIC OF ON OPTION OPTIONALLY OR ORDER OUT OUTER OUTFILE PRIMARY PROCEDURE PURGE RANGE READ REAL REFERENCES REGEXP RENAME REPLACE REQUIRE RESTRICT RETURN REVOKE RIGHT RLIKE ROW ROWS SELECT SET SHOW SMALLINT SPATIAL SQL SSL STORED STRAIGHT_JOIN TABLE TERMINATED THEN TINYBLOB TINYINT TINYTEXT TO TRAILING TRIGGER UNION UNIQUE UNLOCK UNSIGNED UPDATE USAGE USE USING VALUES VARBINARY VARCHAR WHEN WHERE WITH WRITE XOR ZEROFILL').split(' '));

function unquote(s) { return String(s == null ? '' : s).trim().replace(/`/g, '').replace(/^"|"$/g, ''); }

/** split "a, b, c" on top-level commas only */
function splitTop(text, sep) {
  const out = [];
  let depth = 0, q = null, cur = '';
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { cur += c; if (c === q) q = null; continue; }
    if (c === "'" || c === '"' || c === '`') { q = c; cur += c; continue; }
    if (c === '(') depth++;
    if (c === ')') depth--;
    if (c === sep && depth === 0) { out.push(cur); cur = ''; continue; }
    cur += c;
  }
  if (cur.trim() !== '') out.push(cur);
  return out.map((x) => x.trim()).filter((x) => x !== '');
}

/**
 * The tuples inside "VALUES (..),(..),(..)".
 * splitTop() splits on a single character, so it cannot be used with the
 * two-character separator "),"  — instead each parenthesised group is scanned
 * with its own depth/quote tracking.
 */
function valueTuples(rest) {
  const body = String(rest).replace(/^\s*VALUES\s*/i, '');
  const tuples = [];
  let i = 0;
  while (i < body.length) {
    while (i < body.length && body[i] !== '(') i++;
    if (i >= body.length) break;
    let depth = 0, q = null, cur = '';
    let end = i;
    for (let j = i; j < body.length; j++) {
      const c = body[j];
      if (q) { cur += c; if (c === q) q = null; continue; }
      if (c === "'" || c === '`' || c === '"') { q = c; cur += c; continue; }
      if (c === '(') { depth++; if (depth === 1) continue; }
      if (c === ')') { depth--; if (depth === 0) { end = j; break; } }
      cur += c;
    }
    tuples.push(splitTop(cur, ',').map((t) => t.trim()));
    i = end + 1;
  }
  return tuples;
}

class FakeMySQL {
  constructor(opts) {
    this.opts = opts || {};
    this.tables = {};       // name -> { cols: [], unique: [[col,..]], rows: [], auto: 1 }
    this.log = [];
    this.statements = 0;
    this.roundTrips = 0;
    this.errors = [];
    this.notices = [];
  }

  /* ------------------------------ DDL bookkeeping ------------------------- */

  createTable(sql) {
    const m = /CREATE TABLE (?:IF NOT EXISTS )?`?(\w+)`?\s*\(([\s\S]*)\)\s*(ENGINE|DEFAULT CHARSET|$)/i.exec(sql);
    if (!m) { this.notices.push('CREATE TABLE ناشناخته: ' + sql.slice(0, 60)); return; }
    const name = m[1];
    if (this.tables[name] && /IF NOT EXISTS/i.test(sql)) return;
    const t = { cols: [], unique: [], rows: [], auto: 1, primary: null };
    splitTop(m[2], ',').forEach((line) => {
      const key = /^(PRIMARY KEY|UNIQUE KEY|KEY|INDEX|CONSTRAINT|FULLTEXT)\b/i.exec(line);
      if (key) {
        const cols = splitTop((/\(([^)]*)\)/.exec(line) || [, ''])[1], ',').map((c) => unquote(c.replace(/\(\d+\)$/, '')));
        if (/^PRIMARY/i.test(key[1])) t.primary = cols;
        else if (/^UNIQUE/i.test(key[1])) t.unique.push(cols);
        return;
      }
      const col = /^`?(\w+)`?\s+([A-Za-z]+)/.exec(line);
      if (col) t.cols.push(col[1]);
    });
    this.tables[name] = t;
  }

  /* -------------------------------- helpers ------------------------------- */

  table(name, required) {
    const t = this.tables[name];
    if (!t && required) {
      const err = new Error(`Table '${name}' doesn't exist`);
      err.code = 'ER_NO_SUCH_TABLE';
      err.sql = name;
      throw err;
    }
    return t || { cols: [], unique: [], rows: [], auto: 1 };
  }

  literal(token, params, pi) {
    const tk = String(token).trim();
    if (tk === '?') return { v: params[pi.i++], lit: false };
    if (/^NOW\(\)$/i.test(tk)) return { v: now(), lit: true };
    if (/^NULL$/i.test(tk)) return { v: null, lit: true };
    if (/^-?\d+(\.\d+)?$/.test(tk)) return { v: Number(tk), lit: true };
    if (/^'/.test(tk)) return { v: tk.replace(/^'|'$/g, '').replace(/\\'/g, "'"), lit: true };
    if (/^VALUES\s*\(/i.test(tk)) return { v: '##VALUES##', lit: true };
    return { v: null, lit: true };
  }

  /* -------------------------------- INSERT -------------------------------- */

  insert(sql, params) {
    const m = /INSERT (?:IGNORE )?INTO `?(\w+)`?\s*\(([^)]*)\)\s*VALUES\s*([\s\S]*?)(?:\s*ON DUPLICATE KEY UPDATE\s+([\s\S]*))?$/i.exec(sql);
    if (!m) { this.notices.push('INSERT غیرقابل‌فهم: ' + sql.slice(0, 70)); return { affectedRows: 1, insertId: 0 }; }
    const t = this.table(m[1], true);
    const cols = splitTop(m[2], ',').map(unquote);
    const tuples = valueTuples(m[3]);
    const upd = m[4] ? parseAssignments(m[4]) : null;
    let affected = 0;
    const pi = { i: 0 };
    tuples.forEach((tuple) => {
      if (tuple.length !== cols.length) {
        this.errors.push(`INSERT ${m[1]}: ${cols.length} ستون ولی ${tuple.length} مقدار`);
        return;
      }
      const row = {};
      cols.forEach((c, i) => { row[c] = this.literal(tuple[i], params, pi).v; });
      // a column named with a MySQL reserved word is a server-side syntax error;
      // the fake engine catches it here so the CI gate does not need a server
      cols.forEach((c) => {
        if (RESERVED.has(String(c).toUpperCase())) this.errors.push(`ستون «${c}» در ${m[1]} کلمهٔ ذخیره MySQL است (خطای 1064 روی سرور واقعی)`);
      });
      const dup = this.findDuplicate(t, row);
      if (dup) {
        if (upd) upd.forEach((a) => { if (a.col in row) dup[a.col] = row[a.col]; });
        affected += 2;
      } else {
        if (row.id === undefined || row.id === null || row.id === 0) row.id = t.auto;
        t.auto = Math.max(t.auto, Number(row.id) + 1);
        t.rows.push(row);
        affected += 1;
      }
    });
    return { affectedRows: affected, insertId: t.auto - 1 };
  }

  findDuplicate(t, row) {
    const keys = t.unique.length ? t.unique : (t.primary ? [t.primary] : []);
    for (const cols of keys) {
      if (!cols.every((c) => row[c] !== undefined)) continue;
      const hit = t.rows.find((r) => cols.every((c) => String(r[c]) === String(row[c])));
      if (hit) return hit;
    }
    return null;
  }

  /* -------------------------------- UPDATE -------------------------------- */

  update(sql, params) {
    const m = /UPDATE `?(\w+)`?\s+SET\s+([\s\S]*?)(?:\s+WHERE\s+([\s\S]*))?$/i.exec(sql);
    if (!m) return { affectedRows: 0 };
    const t = this.table(m[1]);
    const assigns = m[2].split(',').map((s) => s.trim()).filter(Boolean).map((s) => {
      const [col, expr] = s.split(/\s*=\s*/);
      return { col: unquote(col), expr };
    });
    const where = m[3] ? paramsForWhere(m[3]) : [];
    const pi = { i: 0 };
    const values = assigns.map((a) => this.literal(a.expr, params, pi).v);
    const wv = where.map(() => params[pi.i++]);
    let n = 0;
    const rows = this.matchRows(t, where, wv);
    rows.forEach((r) => { assigns.forEach((a, i) => { r[a.col] = /NOW\(\)/i.test(a.expr) ? now() : values[i]; }); n++; });
    return { affectedRows: n };
  }

  delete(sql, params) {
    const m = /DELETE FROM `?(\w+)`?(?:\s+WHERE\s+([\s\S]*))?$/i.exec(sql);
    if (!m) return { affectedRows: 0 };
    const t = this.table(m[1]);
    const where = m[2] ? paramsForWhere(m[2]) : [];
    const rows = this.matchRows(t, where, params.slice(0, where.length));
    t.rows = t.rows.filter((r) => rows.indexOf(r) < 0);
    return { affectedRows: rows.length };
  }

  /* -------------------------------- SELECT -------------------------------- */

  select(sql, params) {
    const m = /SELECT\s+([\s\S]*?)\s+FROM\s+`?(\w+)`?([\s\S]*?)(?:\bLIMIT\s+(\d+))?$/i.exec(sql);
    if (!m) return [];
    const proj = m[1].trim();
    // information_schema / SHOW style probes: answer generically, never fail
    if (/information_schema/i.test(sql)) {
      if (/COUNT\(\*\)/i.test(proj)) return [{ c: Object.keys(this.tables).length }];
      return Object.keys(this.tables).map((x) => ({ table_name: x, TABLE_NAME: x }));
    }
    const t = this.table(m[2]);
    const where = m[3] ? paramsForWhere(m[3]) : [];
    const wv = [];
    const pi = { i: 0 };
    where.forEach((col) => {
      if (col === '##RAW##') { wv.push(null); return; }
      wv.push(params[pi.i++]);
    });
    let rows = this.matchRows(t, where, wv);
    if (m[4]) rows = rows.slice(0, Number(m[4]));
    if (/COUNT\(\*\)/i.test(proj)) {
      const al = /COUNT\(\*\)\s+AS\s+`?(\w+)`?/i.exec(proj);
      return [{ [al ? al[1] : 'c']: rows.length }];
    }
    if (/^\*\s*$/.test(proj)) return rows.map((r) => Object.assign({}, r));
    const cols = splitTop(proj, ',').map((c) => {
      const as = /`?(\w+)`?\s+AS\s+`?(\w+)`?/i.exec(c);
      if (as) return { from: unquote(as[1]), to: as[2] };
      return { from: unquote(c), to: unquote(c) };
    });
    return rows.map((r) => {
      const o = {};
      cols.forEach((c) => { o[c.to] = r[c.from]; });
      return o;
    });
  }

  matchRows(t, where, values) {
    if (!where.length) return t.rows.slice();
    let vi = 0;
    const preds = [];
    where.forEach((col) => {
      if (col === '##RAW##') { preds.push(() => true); return; }
      const v = values[vi++];
      preds.push((r) => String(r[col]) === String(v));
    });
    if (/\bIS\s+NULL\b/i.test(where.join(' '))) t.rows.slice();
    return t.rows.filter((r) => preds.every((f) => f(r)));
  }

  /* ------------------------------- dispatch ------------------------------- */

  run(sqlRaw, params) {
    this.statements++;
    const sql = String(sqlRaw).replace(/\s+/g, ' ').trim().replace(/;\s*$/, '');
    this.log.push(sql.slice(0, 200));
    const head = sql.split(' ')[0].toUpperCase();
    if (head === 'CREATE') { this.createTable(sql); return { rows: [], affectedRows: 0 }; }
    if (head === 'ALTER' || head === 'DROP' || head === 'TRUNCATE' || head === 'REPLACE' && !/VALUES/i.test(sql)) return { rows: [], affectedRows: 0 };
    if (head === 'INSERT') return this.insert(sql, params || []);
    if (head === 'UPDATE') return this.update(sql, params || []);
    if (head === 'DELETE') return this.delete(sql, params || []);
    if (head === 'SELECT') return { rows: this.select(sql, params || []) };
    if (head === 'SHOW') {
      if (/TABLES/i.test(sql)) return { rows: Object.keys(this.tables).map((x) => ({ Tables_in_db: x })) };
      if (/VARIABLES/i.test(sql)) return { rows: [{ Variable_name: 'character_set_database', Value: 'utf8mb4' }] };
      return { rows: [] };
    }
    if (head === 'SET' || head === 'USE' || head === 'START' || head === 'COMMIT' || head === 'ROLLBACK') return { rows: [], affectedRows: 0 };
    this.notices.push('بدون هندلر: ' + head);
    return { rows: [], affectedRows: 0 };
  }

  /** db.setDriver() adapter (mirrors what db.js expects from mysql2) */
  driver() {
    const self = this;
    const wrap = (sql, params) => { self.roundTrips++; return Promise.resolve(self.run(sql, params)); };
    const client = {
      query: wrap,
      execute: wrap,
      async all(sql, params) { return (await wrap(sql, params)).rows; },
      async one(sql, params) { const r = await this.all(sql, params); return r.length ? r[0] : null; },
      async value(sql, params) { const r = await this.all(sql, params); return r.length ? Object.values(r[0])[0] : null; },
      async count(sql, params) { const r = await this.all(sql, params); const v = r.length ? Object.values(r[0])[0] : 0; return Number(v) || 0; },
      async run(sql, params) { return wrap(sql, params); },
      async insert(table, row) { const keys = Object.keys(row); const BT = '`'; const r = await wrap(`INSERT INTO ${BT}${table}${BT} (${keys.map((k) => BT + k + BT).join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`, keys.map((k) => row[k])); return r.insertId; },
      async update() { return { affectedRows: 0 }; },
      async remove() { return { affectedRows: 0 }; }
    };
    return {
      query: wrap,
      execute: wrap,
      pool: { query: wrap, end: () => Promise.resolve(), on: () => {} },
      getConnection: () => Promise.resolve(client),
      tx: async (fn) => fn(client),
      all: client.all, one: client.one, value: client.value, count: client.count, run: client.run,
      insert: client.insert,
      client
    };
  }
}

function now() { return new Date().toISOString().slice(0, 19).replace('T', ' '); }

function parseAssignments(text) {
  return splitTop(text, ',').map((a) => {
    const m = /^`?(\w+)`?\s*=\s*(.+)$/.exec(a.trim());
    if (!m) return null;
    const val = m[2].trim();
    return { col: m[1], valuesRef: /^VALUES\s*\(/i.test(val) };
  }).filter(Boolean);
}

/** which columns the WHERE clause filters on, in binding order */
function paramsForWhere(whereText) {
  const out = [];
  const re = /`?(\w+)`?\s*(=|<>|!=|>|<|>=|<=|LIKE|IS)\s*(\?|'[^']*'|\d+|NULL|NOW\(\)|[A-Z_.]+)/gi;
  let m;
  while ((m = re.exec(whereText))) {
    if (m[3] === '?') out.push(m[1]);
    else out.push('##RAW##');
  }
  return out;
}

module.exports = { FakeMySQL, RESERVED, splitTop, valueTuples };
