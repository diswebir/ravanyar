'use strict';

const session = require('express-session');
const MySQLStoreFactory = require('express-mysql-session');
const state = require('./state');
const { createPool, migrate } = require('./db');

const MySQLStore = MySQLStoreFactory(session);
const SESSION_TTL_MS = 8 * 60 * 60 * 1000;

/**
 * Connects the runtime to the database described by config.db:
 * creates the pool, applies migrations, and moves sessions to the MySQL store.
 */
async function connectDatabase(config, store) {
  const pool = await createPool(config.db);
  try {
    await migrate(pool);
  } catch (err) {
    await pool.end().catch(() => {});
    throw err;
  }
  const sessionStore = new MySQLStore({
    host: config.db.host,
    port: Number(config.db.port || 3306),
    user: config.db.user,
    password: config.db.password,
    database: config.db.database,
    createDatabaseTable: true,
    clearExpired: true,
    checkExpirationInterval: 15 * 60 * 1000,
    expiration: SESSION_TTL_MS,
    schema: { tableName: 'app_sessions' },
  });
  await sessionStore.onReady();
  if (state.pool) await state.pool.end().catch(() => {});
  state.pool = pool;
  state.config = config;
  store.use(sessionStore);
  return pool;
}

module.exports = { connectDatabase, SESSION_TTL_MS };
