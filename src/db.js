'use strict';

const mysql = require('mysql2/promise');
const { validateDatabaseIdentifier } = require('../lib/security');

const TABLE_OPTIONS = 'ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci';

/**
 * Versioned schema. Append new migrations; never edit an applied one.
 * Timestamps are stored in UTC (the session time zone is forced to +00:00).
 */
const MIGRATIONS = [
  {
    version: 1,
    name: 'initial-schema',
    statements: [
      `CREATE TABLE IF NOT EXISTS tenants (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        name VARCHAR(160) NOT NULL,
        active TINYINT(1) NOT NULL DEFAULT 1,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
      ) ${TABLE_OPTIONS}`,

      `CREATE TABLE IF NOT EXISTS users (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        tenant_id BIGINT UNSIGNED NULL,
        name VARCHAR(160) NOT NULL,
        email VARCHAR(190) NOT NULL,
        password_hash VARCHAR(255) NOT NULL,
        role ENUM('superadmin','admin','psychologist','secretary') NOT NULL,
        active TINYINT(1) NOT NULL DEFAULT 1,
        last_login_at DATETIME NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uq_users_email (email),
        KEY idx_users_tenant (tenant_id),
        CONSTRAINT fk_users_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
      ) ${TABLE_OPTIONS}`,

      `CREATE TABLE IF NOT EXISTS plans (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        tenant_id BIGINT UNSIGNED NOT NULL,
        name VARCHAR(120) NOT NULL,
        completed_test_limit INT UNSIGNED NOT NULL,
        completed_tests INT UNSIGNED NOT NULL DEFAULT 0,
        expires_on DATE NULL,
        active TINYINT(1) NOT NULL DEFAULT 1,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        KEY idx_plans_tenant_active (tenant_id, active),
        CONSTRAINT fk_plans_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
      ) ${TABLE_OPTIONS}`,

      `CREATE TABLE IF NOT EXISTS clients (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        tenant_id BIGINT UNSIGNED NOT NULL,
        full_name VARCHAR(160) NOT NULL,
        mobile VARCHAR(32) NULL,
        birth_year SMALLINT UNSIGNED NULL,
        consent_at DATETIME NULL,
        consent_by BIGINT UNSIGNED NULL,
        created_by BIGINT UNSIGNED NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        KEY idx_clients_tenant_name (tenant_id, full_name),
        CONSTRAINT fk_clients_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
      ) ${TABLE_OPTIONS}`,

      `CREATE TABLE IF NOT EXISTS invitations (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        tenant_id BIGINT UNSIGNED NOT NULL,
        client_id BIGINT UNSIGNED NOT NULL,
        plan_id BIGINT UNSIGNED NULL,
        test_code VARCHAR(60) NOT NULL,
        token_hash CHAR(64) NOT NULL,
        status ENUM('pending','started','completed','revoked','expired') NOT NULL DEFAULT 'pending',
        expires_at DATETIME NOT NULL,
        started_at DATETIME NULL,
        completed_at DATETIME NULL,
        revoked_at DATETIME NULL,
        created_by BIGINT UNSIGNED NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uq_invitations_token (token_hash),
        KEY idx_invitations_tenant_status (tenant_id, status),
        KEY idx_invitations_client (client_id),
        CONSTRAINT fk_invitations_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
        CONSTRAINT fk_invitations_client FOREIGN KEY (client_id) REFERENCES clients(id) ON DELETE CASCADE
      ) ${TABLE_OPTIONS}`,

      `CREATE TABLE IF NOT EXISTS answers (
        invitation_id BIGINT UNSIGNED NOT NULL,
        item_no SMALLINT UNSIGNED NOT NULL,
        answer_value TINYINT UNSIGNED NOT NULL,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (invitation_id, item_no),
        CONSTRAINT fk_answers_invitation FOREIGN KEY (invitation_id) REFERENCES invitations(id) ON DELETE CASCADE
      ) ${TABLE_OPTIONS}`,

      `CREATE TABLE IF NOT EXISTS audit_logs (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        tenant_id BIGINT UNSIGNED NULL,
        user_id BIGINT UNSIGNED NULL,
        action VARCHAR(80) NOT NULL,
        entity_type VARCHAR(40) NULL,
        entity_id BIGINT UNSIGNED NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        KEY idx_audit_tenant_created (tenant_id, created_at)
      ) ${TABLE_OPTIONS}`,
    ],
  },
];

/** Creates a pool for the given settings. Every connection runs in UTC. */
async function createPool(db) {
  if (!validateDatabaseIdentifier(db.database)) throw new Error('نام دیتابیس نامعتبر است.');
  const pool = mysql.createPool({
    host: db.host,
    port: Number(db.port || 3306),
    user: db.user,
    password: db.password,
    database: db.database,
    waitForConnections: true,
    connectionLimit: 5,
    connectTimeout: 10000,
    charset: 'utf8mb4',
    timezone: 'Z',
    dateStrings: false,
  });
  pool.on('connection', connection => {
    connection.query("SET time_zone = '+00:00'", err => {
      if (err) console.error('Could not set session time zone:', err.code);
    });
  });
  await pool.query('SELECT 1');
  return pool;
}

async function migrate(pool) {
  await pool.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
    version INT UNSIGNED NOT NULL PRIMARY KEY,
    name VARCHAR(120) NOT NULL,
    applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
  ) ${TABLE_OPTIONS}`);
  const [rows] = await pool.query('SELECT version FROM schema_migrations');
  const applied = new Set(rows.map(r => Number(r.version)));
  for (const migration of MIGRATIONS) {
    if (applied.has(migration.version)) continue;
    for (const statement of migration.statements) await pool.query(statement);
    await pool.execute('INSERT INTO schema_migrations (version, name) VALUES (?, ?)', [migration.version, migration.name]);
  }
}

/** Runs fn(connection) inside a transaction. Rolls back on any thrown error. */
async function withTransaction(pool, fn) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const result = await fn(conn);
    await conn.commit();
    return result;
  } catch (err) {
    await conn.rollback().catch(() => {});
    throw err;
  } finally {
    conn.release();
  }
}

module.exports = { createPool, migrate, withTransaction, MIGRATIONS };
