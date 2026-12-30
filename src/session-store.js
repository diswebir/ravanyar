'use strict';

const session = require('express-session');

/**
 * Session store that can be switched at runtime: MemoryStore until the database is
 * configured (during install), then the MySQL-backed store. Keeps one middleware instance.
 */
class SwitchableStore extends session.Store {
  constructor() {
    super();
    this.target = new session.MemoryStore();
  }

  use(store) {
    this.target = store;
  }

  get(sid, cb) {
    this.target.get(sid, cb);
  }

  set(sid, sess, cb) {
    this.target.set(sid, sess, cb);
  }

  destroy(sid, cb) {
    this.target.destroy(sid, cb);
  }

  touch(sid, sess, cb) {
    if (typeof this.target.touch === 'function') this.target.touch(sid, sess, cb);
    else if (cb) cb(null);
  }
}

module.exports = { SwitchableStore };
