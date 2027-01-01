-- سامانه تک‌کلینیکی روان‌کلینیک (MySQL 5.7+ / 8.0+ / MariaDB 10.3+)
-- کدگذاری: utf8mb4_unicode_ci · همه زمان‌ها UTC

CREATE TABLE IF NOT EXISTS settings (
  skey VARCHAR(80) NOT NULL PRIMARY KEY,
  svalue LONGTEXT NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS users (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  role ENUM('admin','psychologist','secretary') NOT NULL DEFAULT 'secretary',
  full_name VARCHAR(140) NOT NULL,
  email VARCHAR(190) NOT NULL UNIQUE,
  password_hash VARCHAR(120) NOT NULL,
  status ENUM('active','disabled') NOT NULL DEFAULT 'active',
  failed_logins INT NOT NULL DEFAULT 0,
  locked_until DATETIME NULL,
  last_login_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS clients (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  full_name VARCHAR(160) NOT NULL,
  phone VARCHAR(40) NULL,
  gender ENUM('female','male','other') NULL,
  age SMALLINT UNSIGNED NULL,
  birth_year SMALLINT UNSIGNED NULL,
  education VARCHAR(100) NULL,
  marital_status VARCHAR(60) NULL,
  occupation VARCHAR(120) NULL,
  notes TEXT NULL,
  consent_at DATETIME NULL,
  created_by INT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_clients_name (full_name),
  INDEX idx_clients_phone (phone),
  CONSTRAINT fk_clients_creator FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS couples (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  title VARCHAR(180) NOT NULL,
  partner1_client_id INT UNSIGNED NOT NULL,
  partner2_client_id INT UNSIGNED NOT NULL,
  partner1_label VARCHAR(40) NOT NULL DEFAULT 'نفر اول (خانم / داوطلب ۱)',
  partner2_label VARCHAR(40) NOT NULL DEFAULT 'نفر دوم (آقا / داوطلب ۲)',
  status ENUM('active','completed','archived') NOT NULL DEFAULT 'active',
  psychologist_note TEXT NULL,
  locked_at DATETIME NULL,
  locked_by INT UNSIGNED NULL,
  created_by INT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_couples_status (status),
  CONSTRAINT fk_couple_p1 FOREIGN KEY (partner1_client_id) REFERENCES clients(id) ON DELETE CASCADE,
  CONSTRAINT fk_couple_p2 FOREIGN KEY (partner2_client_id) REFERENCES clients(id) ON DELETE CASCADE,
  CONSTRAINT fk_couple_locked_by FOREIGN KEY (locked_by) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT fk_couple_created_by FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS assessments (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  client_id INT UNSIGNED NOT NULL,
  couple_id INT UNSIGNED NULL,
  partner_slot TINYINT NULL,
  created_by INT UNSIGNED NULL,
  token_hash CHAR(64) NOT NULL UNIQUE,
  token_enc TEXT NULL,
  seed VARCHAR(64) NOT NULL,
  order_mode ENUM('interleaved','sequential') NOT NULL DEFAULT 'interleaved',
  proctor_mode ENUM('standard','strict') NOT NULL DEFAULT 'standard',
  status ENUM('pending','in_progress','completed','expired','cancelled') NOT NULL DEFAULT 'pending',
  expires_at DATETIME NOT NULL,
  device_hash CHAR(64) NULL,
  started_at DATETIME NULL,
  last_seen_at DATETIME NULL,
  completed_at DATETIME NULL,
  current_code VARCHAR(20) NULL,
  current_shown_at DATETIME(3) NULL,
  answered_count INT NOT NULL DEFAULT 0,
  revision_count INT NOT NULL DEFAULT 0,
  tab_switches INT NOT NULL DEFAULT 0,
  proctor_score INT NOT NULL DEFAULT 0,
  validity_status VARCHAR(20) NULL,
  result_json LONGTEXT NULL,
  psychologist_note TEXT NULL,
  locked_at DATETIME NULL,
  locked_by INT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_assess_client (client_id),
  INDEX idx_assess_couple (couple_id, partner_slot),
  INDEX idx_assess_status (status),
  CONSTRAINT fk_assess_client FOREIGN KEY (client_id) REFERENCES clients(id) ON DELETE CASCADE,
  CONSTRAINT fk_assess_couple FOREIGN KEY (couple_id) REFERENCES couples(id) ON DELETE SET NULL,
  CONSTRAINT fk_assess_creator FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT fk_assess_locked_by FOREIGN KEY (locked_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS responses (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  assessment_id INT UNSIGNED NOT NULL,
  seq INT NOT NULL,
  item_code VARCHAR(20) NOT NULL,
  item_kind ENUM('neo','attention') NOT NULL DEFAULT 'neo',
  choice TINYINT NOT NULL,
  shown_at DATETIME(3) NULL,
  answered_at DATETIME(3) NULL,
  rt_ms INT UNSIGNED NULL,
  UNIQUE KEY uq_resp_seq (assessment_id, seq),
  UNIQUE KEY uq_resp_item (assessment_id, item_code),
  CONSTRAINT fk_resp_assess FOREIGN KEY (assessment_id) REFERENCES assessments(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS proctor_events (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  assessment_id INT UNSIGNED NOT NULL,
  event_type VARCHAR(40) NOT NULL,
  severity ENUM('info','warn','critical') NOT NULL DEFAULT 'info',
  item_code VARCHAR(20) NULL,
  detail VARCHAR(255) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX idx_proctor_assess (assessment_id, id),
  CONSTRAINT fk_proctor_assess FOREIGN KEY (assessment_id) REFERENCES assessments(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS sessions (
  sid VARCHAR(128) NOT NULL PRIMARY KEY,
  data MEDIUMTEXT NOT NULL,
  expires BIGINT NOT NULL,
  INDEX idx_sessions_exp (expires)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS audit_logs (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  actor_id INT UNSIGNED NULL,
  action VARCHAR(64) NOT NULL,
  target VARCHAR(120) NULL,
  meta TEXT NULL,
  ip_hash CHAR(64) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_audit_created (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
