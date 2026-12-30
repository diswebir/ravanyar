'use strict';
/**
 * ذخیره‌ی نشست در MySQL. روی cPanel معمولاً چند فرایند Node اجرا می‌شود؛
 * نشست حافظه‌ای در هر فرایند جدا است و کاربر بیرون می‌افتد. با جدول sessions
 * همه‌ی فرایندها یک منبع مشترک دارند.
 */
const session = require('express-session');
const db = require('./db');

const DEFAULT_TTL_MS = 8 * 60 * 60 * 1000;

function expiresOf(sess) {
  if (sess && sess.cookie && sess.cookie.expires) return new Date(sess.cookie.expires);
  const ttl = (sess && sess.cookie && sess.cookie.originalMaxAge) || DEFAULT_TTL_MS;
  return new Date(Date.now() + ttl);
}

class MySqlSessionStore extends session.Store {
  get(sid, cb) {
    db.one('SELECT data, expires_at FROM sessions WHERE sid = ?', [sid])
      .then((row) => {
        if (!row) return cb(null, null);
        if (new Date(row.expires_at).getTime() < Date.now()) {
          return db.query('DELETE FROM sessions WHERE sid = ?', [sid]).then(() => cb(null, null));
        }
        return cb(null, JSON.parse(row.data));
      })
      .catch((err) => cb(err));
  }

  set(sid, sess, cb) {
    const expires = expiresOf(sess);
    db.query(
      `INSERT INTO sessions (sid, data, expires_at) VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE data = VALUES(data), expires_at = VALUES(expires_at)`,
      [sid, JSON.stringify(sess), expires],
    )
      .then(() => {
        if (Math.random() < 0.02) db.query('DELETE FROM sessions WHERE expires_at < ?', [new Date()]).catch(() => {});
        if (cb) cb(null);
      })
      .catch((err) => { if (cb) cb(err); });
  }

  destroy(sid, cb) {
    db.query('DELETE FROM sessions WHERE sid = ?', [sid])
      .then(() => cb && cb(null))
      .catch((err) => cb && cb(err));
  }

  touch(sid, sess, cb) {
    db.query('UPDATE sessions SET expires_at = ? WHERE sid = ?', [expiresOf(sess), sid])
      .then(() => cb && cb(null))
      .catch((err) => cb && cb(err));
  }
}

/**
 * پیش از نصب، نشست در حافظه نگه‌داری می‌شود؛ بعد از نصب به MySQL منتقل می‌شود.
 */
class SwitchableStore extends session.Store {
  constructor(initial) {
    super();
    this.target = initial;
  }

  switchTo(store) {
    this.target = store;
  }

  get(...args) { return this.target.get(...args); }

  set(...args) { return this.target.set(...args); }

  destroy(...args) { return this.target.destroy(...args); }

  touch(...args) { return this.target.touch(...args); }
}

module.exports = { MySqlSessionStore, SwitchableStore, expiresOf };
