'use strict';
const session = require('express-session');
const db = require('./db');

// Callback-safe session store: MemoryStore before install, MySQL or SQLite after install.
class DynamicDbStore extends session.Store {
  constructor() {
    super();
    this.mem = new session.MemoryStore();
  }

  get(sid, cb) {
    if (!db.hasPool()) return this.mem.get(sid, cb);
    db.one('SELECT data, expires FROM sessions WHERE sid = ?', [sid])
      .then((row) => {
        if (!row || Number(row.expires) < Date.now()) {
          if (row) db.query('DELETE FROM sessions WHERE sid = ?', [sid]).catch(() => {});
          return cb(null, null);
        }
        let parsed = null;
        try { parsed = JSON.parse(row.data); } catch (_) { return cb(null, null); }
        return cb(null, parsed);
      })
      .catch((err) => cb(err));
  }

  set(sid, sess, cb) {
    if (!db.hasPool()) return this.mem.set(sid, sess, cb);
    const exp = sess && sess.cookie && sess.cookie.expires
      ? new Date(sess.cookie.expires).getTime()
      : Date.now() + 10 * 3600 * 1000;
    db.upsertSession(sid, JSON.stringify(sess), exp)
      .then(() => {
        if (Math.random() < 0.02) {
          db.query('DELETE FROM sessions WHERE expires < ?', [Date.now()]).catch(() => {});
        }
        cb && cb(null);
      })
      .catch((err) => cb && cb(err));
  }

  destroy(sid, cb) {
    if (!db.hasPool()) return this.mem.destroy(sid, cb);
    db.query('DELETE FROM sessions WHERE sid = ?', [sid])
      .then(() => cb && cb(null))
      .catch((err) => cb && cb(err));
  }

  touch(sid, sess, cb) {
    this.set(sid, sess, cb);
  }
}

async function destroyUserSessions(userId, exceptSid = null) {
  if (!db.hasPool()) return;
  try {
    const rows = await db.query('SELECT sid, data FROM sessions');
    for (const r of rows) {
      if (exceptSid && r.sid === exceptSid) continue;
      try {
        const parsed = JSON.parse(r.data);
        if (parsed && Number(parsed.userId) === Number(userId)) {
          await db.query('DELETE FROM sessions WHERE sid = ?', [r.sid]);
        }
      } catch (_) {}
    }
  } catch (_) {}
}

module.exports = { DynamicDbStore, DynamicMySqlStore: DynamicDbStore, destroyUserSessions };
