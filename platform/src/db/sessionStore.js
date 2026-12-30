/**
 * sessionStore.js — session store مبتنی بر MySQL برای express-session
 * باعث می‌شود sessionها بعد از ری‌استارت سرور از بین نروند.
 */
'use strict';

const session = require('express-session');
const { query, queryOne } = require('./pool');

class MysqlStore extends session.Store {
  async get(sid) {
    try {
      const row = await queryOne(
        'SELECT sess, expires_at FROM web_sessions WHERE sid = ?',
        [sid]
      );
      if (!row) return null;
      if (new Date(row.expires_at).getTime() < Date.now()) {
        await query('DELETE FROM web_sessions WHERE sid = ?', [sid]);
        return null;
      }
      return parseJsonCol(row.sess, null);
    } catch (err) {
      console.error('[sessionStore] get error:', err.message);
      return null;
    }
  }

  async set(sid, sess, ttlMs) {
    try {
      const expires = new Date(Date.now() + (ttlMs || 86400000));
      await query(
        'INSERT INTO web_sessions (sid, sess, expires_at) VALUES (?, ?, ?) ' +
        'ON DUPLICATE KEY UPDATE sess = VALUES(sess), expires_at = VALUES(expires_at)',
        [sid, JSON.stringify(sess), expires]
      );
    } catch (err) {
      console.error('[sessionStore] set error:', err.message);
    }
  }

  async destroy(sid) {
    try {
      await query('DELETE FROM web_sessions WHERE sid = ?', [sid]);
    } catch (err) {
      console.error('[sessionStore] destroy error:', err.message);
    }
  }

  async touch(sid, sess, ttlMs) {
    return this.set(sid, sess, ttlMs);
  }

  /** پاکسازی جلسات منقضی */
  async clearExpired() {
    await query('DELETE FROM web_sessions WHERE expires_at < NOW()');
  }
}

module.exports = MysqlStore;
