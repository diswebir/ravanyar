'use strict';
/**
 * مهاجرت‌های پایگاه‌داده. هر مهاجرت یک‌بار اجرا و در جدول schema_migrations ثبت می‌شود.
 * برای تغییرات بعدی، یک مورد جدید با شماره‌ی بزرگ‌تر به انتهای فهرست اضافه کنید.
 */
const TABLE_OPTIONS = 'ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci';

const MIGRATIONS = [
  {
    version: 1,
    name: 'initial-schema',
    statements: [
      `CREATE TABLE IF NOT EXISTS packages (
        id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        name VARCHAR(120) NOT NULL,
        max_participants INT UNSIGNED NOT NULL,
        assessments VARCHAR(255) NOT NULL,
        is_active TINYINT(1) NOT NULL DEFAULT 1,
        created_at DATETIME(3) NOT NULL
      ) ${TABLE_OPTIONS}`,

      `CREATE TABLE IF NOT EXISTS centers (
        id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        name VARCHAR(190) NOT NULL,
        package_id INT UNSIGNED NOT NULL,
        status ENUM('active','suspended') NOT NULL DEFAULT 'active',
        created_at DATETIME(3) NOT NULL,
        INDEX idx_centers_package (package_id),
        CONSTRAINT fk_centers_package FOREIGN KEY (package_id) REFERENCES packages(id)
      ) ${TABLE_OPTIONS}`,

      `CREATE TABLE IF NOT EXISTS users (
        id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        center_id INT UNSIGNED NULL,
        email VARCHAR(190) NOT NULL,
        full_name VARCHAR(160) NOT NULL,
        password_hash VARCHAR(255) NOT NULL,
        role ENUM('admin','manager','secretary','specialist') NOT NULL,
        is_active TINYINT(1) NOT NULL DEFAULT 1,
        last_login_at DATETIME(3) NULL,
        created_at DATETIME(3) NOT NULL,
        UNIQUE KEY uq_users_email (email),
        INDEX idx_users_center (center_id),
        CONSTRAINT fk_users_center FOREIGN KEY (center_id) REFERENCES centers(id)
      ) ${TABLE_OPTIONS}`,

      `CREATE TABLE IF NOT EXISTS invites (
        id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        center_id INT UNSIGNED NOT NULL,
        token_hash CHAR(64) NOT NULL,
        token_enc TEXT NULL,
        assessment_code VARCHAR(40) NOT NULL,
        created_by INT UNSIGNED NOT NULL,
        created_at DATETIME(3) NOT NULL,
        expires_at DATETIME(3) NOT NULL,
        used_at DATETIME(3) NULL,
        revoked_at DATETIME(3) NULL,
        participant_id INT UNSIGNED NULL,
        UNIQUE KEY uq_invites_token (token_hash),
        INDEX idx_invites_center (center_id, created_at),
        CONSTRAINT fk_invites_center FOREIGN KEY (center_id) REFERENCES centers(id)
      ) ${TABLE_OPTIONS}`,

      `CREATE TABLE IF NOT EXISTS participants (
        id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        center_id INT UNSIGNED NOT NULL,
        full_name VARCHAR(160) NOT NULL,
        phone VARCHAR(40) NULL,
        email VARCHAR(190) NULL,
        age TINYINT UNSIGNED NOT NULL,
        consent_at DATETIME(3) NOT NULL,
        created_at DATETIME(3) NOT NULL,
        INDEX idx_participants_center (center_id, created_at),
        INDEX idx_participants_name (center_id, full_name),
        CONSTRAINT fk_participants_center FOREIGN KEY (center_id) REFERENCES centers(id)
      ) ${TABLE_OPTIONS}`,

      `CREATE TABLE IF NOT EXISTS attempts (
        id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        center_id INT UNSIGNED NOT NULL,
        participant_id INT UNSIGNED NOT NULL,
        invite_id INT UNSIGNED NOT NULL,
        assessment_code VARCHAR(40) NOT NULL,
        seed CHAR(32) NOT NULL,
        status ENUM('in_progress','completed','expired') NOT NULL DEFAULT 'in_progress',
        current_item INT UNSIGNED NULL,
        current_kind VARCHAR(12) NULL,
        current_shown_at DATETIME(3) NULL,
        integrity_events INT UNSIGNED NOT NULL DEFAULT 0,
        started_at DATETIME(3) NOT NULL,
        finished_at DATETIME(3) NULL,
        last_activity_at DATETIME(3) NOT NULL,
        UNIQUE KEY uq_attempts_invite (invite_id),
        INDEX idx_attempts_center (center_id, started_at),
        INDEX idx_attempts_participant (participant_id),
        CONSTRAINT fk_attempts_center FOREIGN KEY (center_id) REFERENCES centers(id),
        CONSTRAINT fk_attempts_participant FOREIGN KEY (participant_id) REFERENCES participants(id) ON DELETE CASCADE
      ) ${TABLE_OPTIONS}`,

      `CREATE TABLE IF NOT EXISTS answers (
        id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        center_id INT UNSIGNED NOT NULL,
        attempt_id INT UNSIGNED NOT NULL,
        item_id INT UNSIGNED NOT NULL,
        value TINYINT UNSIGNED NOT NULL,
        latency_ms INT UNSIGNED NULL,
        answered_at DATETIME(3) NOT NULL,
        UNIQUE KEY uq_answers_item (attempt_id, item_id),
        INDEX idx_answers_center (center_id),
        CONSTRAINT fk_answers_attempt FOREIGN KEY (attempt_id) REFERENCES attempts(id) ON DELETE CASCADE
      ) ${TABLE_OPTIONS}`,

      `CREATE TABLE IF NOT EXISTS integrity_events (
        id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        center_id INT UNSIGNED NOT NULL,
        attempt_id INT UNSIGNED NOT NULL,
        event_type VARCHAR(40) NOT NULL,
        created_at DATETIME(3) NOT NULL,
        INDEX idx_integrity_attempt (attempt_id),
        CONSTRAINT fk_integrity_attempt FOREIGN KEY (attempt_id) REFERENCES attempts(id) ON DELETE CASCADE
      ) ${TABLE_OPTIONS}`,

      `CREATE TABLE IF NOT EXISTS audit_logs (
        id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        center_id INT UNSIGNED NULL,
        user_id INT UNSIGNED NULL,
        action VARCHAR(80) NOT NULL,
        detail VARCHAR(500) NULL,
        ip VARCHAR(64) NULL,
        created_at DATETIME(3) NOT NULL,
        INDEX idx_audit_center (center_id, created_at),
        INDEX idx_audit_created (created_at)
      ) ${TABLE_OPTIONS}`,

      `CREATE TABLE IF NOT EXISTS sessions (
        sid VARCHAR(128) NOT NULL PRIMARY KEY,
        data MEDIUMTEXT NOT NULL,
        expires_at DATETIME(3) NOT NULL,
        INDEX idx_sessions_expires (expires_at)
      ) ${TABLE_OPTIONS}`,
    ],
  },
];

const MIGRATIONS_TABLE = `CREATE TABLE IF NOT EXISTS schema_migrations (
  version INT UNSIGNED NOT NULL PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  applied_at DATETIME(3) NOT NULL
) ${TABLE_OPTIONS}`;

async function runMigrations(pool) {
  await pool.query(MIGRATIONS_TABLE);
  const [rows] = await pool.query('SELECT version FROM schema_migrations');
  const applied = new Set(rows.map((r) => r.version));
  for (const migration of MIGRATIONS) {
    if (applied.has(migration.version)) continue;
    for (const sql of migration.statements) {
      await pool.query(sql);
    }
    await pool.query('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)', [
      migration.version,
      migration.name,
      new Date(),
    ]);
  }
  return MIGRATIONS.map((m) => m.version);
}

module.exports = { MIGRATIONS, runMigrations };
