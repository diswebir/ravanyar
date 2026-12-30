-- ============================================================
-- NEOSAAS — schema.sql (توسط جادوگر نصب اجرا می‌شود)
-- دیتابیس: MySQL 5.7+ / MariaDB 10.2+ / utf8mb4
-- ستون‌ها دقیقاً مطابق کدهای مسیرها (routes) طراحی شده‌اند
-- ============================================================

SET NAMES utf8mb4;
SET FOREIGN_KEY_CHECKS = 0;

-- ---------- مراکز ----------
CREATE TABLE IF NOT EXISTS `centers` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `name` VARCHAR(150) NOT NULL,
  `code` VARCHAR(50) DEFAULT NULL,
  `phone` VARCHAR(30) DEFAULT NULL,
  `email` VARCHAR(190) DEFAULT NULL,
  `address` TEXT DEFAULT NULL,
  `is_active` TINYINT(1) NOT NULL DEFAULT 1,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_centers_code` (`code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------- کاربران (super_admin / center_admin / center_staff) ----------
CREATE TABLE IF NOT EXISTS `users` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `name` VARCHAR(100) NOT NULL,
  `email` VARCHAR(190) NOT NULL,
  `password_hash` VARCHAR(255) NOT NULL,
  `role` ENUM('super_admin','center_admin','center_staff') NOT NULL,
  `center_id` INT UNSIGNED DEFAULT NULL,
  `is_active` TINYINT(1) NOT NULL DEFAULT 1,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_users_email` (`email`),
  KEY `idx_users_role` (`role`),
  KEY `idx_users_center` (`center_id`),
  CONSTRAINT `fk_users_center` FOREIGN KEY (`center_id`) REFERENCES `centers` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------- آزمون‌ها ----------
CREATE TABLE IF NOT EXISTS `tests` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `code` VARCHAR(50) NOT NULL,
  `title` VARCHAR(200) NOT NULL,
  `description` TEXT DEFAULT NULL,
  `language` VARCHAR(10) NOT NULL DEFAULT 'fa',
  `min_per_factor` INT NOT NULL DEFAULT 20,
  `max_per_factor` INT NOT NULL DEFAULT 50,
  `reserve_additional` INT NOT NULL DEFAULT 10,
  `total_max` INT NOT NULL DEFAULT 150,
  `confidence_threshold` DECIMAL(3,2) NOT NULL DEFAULT 0.75,
  `is_active` TINYINT(1) NOT NULL DEFAULT 1,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_tests_code` (`code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------- پارامترها (عوامل) ----------
CREATE TABLE IF NOT EXISTS `factors` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `test_id` INT UNSIGNED NOT NULL,
  `code` VARCHAR(50) NOT NULL,
  `name` VARCHAR(100) NOT NULL,
  `description` TEXT DEFAULT NULL,
  `position` INT NOT NULL DEFAULT 0,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_factors_test_code` (`test_id`,`code`),
  KEY `idx_factors_test` (`test_id`),
  CONSTRAINT `fk_factors_test` FOREIGN KEY (`test_id`) REFERENCES `tests` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------- بانک سوالات ----------
CREATE TABLE IF NOT EXISTS `items` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `test_id` INT UNSIGNED NOT NULL,
  `factor_id` INT UNSIGNED DEFAULT NULL COMMENT 'برای سوالات validation می‌تواند NULL باشد',
  `kind` ENUM('standard','adaptive','validation') NOT NULL DEFAULT 'standard',
  `text` TEXT NOT NULL,
  `position` INT NOT NULL DEFAULT 0,
  `keying` ENUM('normal','reverse') NOT NULL DEFAULT 'normal',
  `check_flag` TINYINT(1) NOT NULL DEFAULT 0,
  `check_type` VARCHAR(30) DEFAULT NULL COMMENT 'attention | honesty | consistency_a | consistency_b',
  `expected_value` INT DEFAULT NULL COMMENT 'پاسخ مورد انتظار سوال کنترلی',
  `related_factor` VARCHAR(10) DEFAULT NULL,
  `difficulty` INT NOT NULL DEFAULT 3,
  `is_active` TINYINT(1) NOT NULL DEFAULT 1,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_items_test_factor_pos` (`test_id`,`factor_id`,`position`),
  KEY `idx_items_factor` (`factor_id`),
  KEY `idx_items_test_kind` (`test_id`,`kind`),
  CONSTRAINT `fk_items_factor` FOREIGN KEY (`factor_id`) REFERENCES `factors` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_items_test` FOREIGN KEY (`test_id`) REFERENCES `tests` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------- بسته‌ها ----------
CREATE TABLE IF NOT EXISTS `packages` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `name` VARCHAR(120) NOT NULL,
  `description` TEXT DEFAULT NULL,
  `test_ids` JSON DEFAULT NULL COMMENT 'شناسه آزمون‌های قابل دسترس در این بسته',
  `max_patients` INT NOT NULL DEFAULT 10,
  `duration_days` INT NOT NULL DEFAULT 365,
  `price` INT NOT NULL DEFAULT 0,
  `is_active` TINYINT(1) NOT NULL DEFAULT 1,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_packages_name` (`name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------- واگذاری بسته به مرکز (تخصیص دستی مدیر) ----------
CREATE TABLE IF NOT EXISTS `center_packages` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `center_id` INT UNSIGNED NOT NULL,
  `package_id` INT UNSIGNED NOT NULL,
  `max_patients_override` INT DEFAULT NULL,
  `granted_by` INT UNSIGNED DEFAULT NULL,
  `granted_at` DATETIME DEFAULT NULL,
  `expires_at` DATETIME DEFAULT NULL,
  `is_active` TINYINT(1) NOT NULL DEFAULT 1,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_cp_center` (`center_id`),
  KEY `idx_cp_package` (`package_id`),
  CONSTRAINT `fk_cp_center` FOREIGN KEY (`center_id`) REFERENCES `centers` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_cp_package` FOREIGN KEY (`package_id`) REFERENCES `packages` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------- بیماران ----------
CREATE TABLE IF NOT EXISTS `patients` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `center_id` INT UNSIGNED NOT NULL,
  `full_name` VARCHAR(150) NOT NULL,
  `national_code` VARCHAR(30) DEFAULT NULL,
  `phone` VARCHAR(30) DEFAULT NULL,
  `birth_year` INT DEFAULT NULL,
  `gender` ENUM('male','female') DEFAULT NULL,
  `notes` TEXT DEFAULT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_patients_center_nid` (`center_id`,`national_code`),
  KEY `idx_patients_center` (`center_id`),
  KEY `idx_patients_phone` (`phone`),
  CONSTRAINT `fk_patients_center` FOREIGN KEY (`center_id`) REFERENCES `centers` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------- جلسات آزمون ----------
CREATE TABLE IF NOT EXISTS `exam_sessions` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `token` CHAR(64) NOT NULL,
  `patient_id` INT UNSIGNED NOT NULL,
  `center_id` INT UNSIGNED NOT NULL,
  `test_id` INT UNSIGNED NOT NULL,
  `status` ENUM('pending','in_progress','completed','cancelled','expired') NOT NULL DEFAULT 'pending',
  `item_plan` JSON DEFAULT NULL,
  `patient_snapshot` JSON DEFAULT NULL COMMENT 'اطلاعات ثبت‌نام بیمار در لحظه شروع',
  `answered_count` INT NOT NULL DEFAULT 0,
  `flag_count` INT NOT NULL DEFAULT 0,
  `registered_at` DATETIME DEFAULT NULL,
  `started_at` DATETIME DEFAULT NULL,
  `completed_at` DATETIME DEFAULT NULL,
  `created_by` INT UNSIGNED DEFAULT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_sessions_token` (`token`),
  KEY `idx_sessions_patient` (`patient_id`),
  KEY `idx_sessions_center` (`center_id`),
  KEY `idx_sessions_test` (`test_id`),
  KEY `idx_sessions_status` (`status`),
  CONSTRAINT `fk_sessions_patient` FOREIGN KEY (`patient_id`) REFERENCES `patients` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_sessions_center` FOREIGN KEY (`center_id`) REFERENCES `centers` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_sessions_test` FOREIGN KEY (`test_id`) REFERENCES `tests` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------- رویدادهای ضدتقلب ----------
CREATE TABLE IF NOT EXISTS `session_events` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `session_id` INT UNSIGNED NOT NULL,
  `type` VARCHAR(40) NOT NULL,
  `payload` JSON DEFAULT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_events_session_type` (`session_id`,`type`),
  CONSTRAINT `fk_events_session` FOREIGN KEY (`session_id`) REFERENCES `exam_sessions` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------- پاسخ‌های ثبت‌شده ----------
CREATE TABLE IF NOT EXISTS `session_answers` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `session_id` INT UNSIGNED NOT NULL,
  `item_id` INT UNSIGNED NOT NULL,
  `factor_id` INT UNSIGNED DEFAULT NULL,
  `value` TINYINT NOT NULL,
  `elapsed_ms` INT NOT NULL DEFAULT 0,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_answers_session_item` (`session_id`,`item_id`),
  KEY `idx_answers_factor` (`factor_id`),
  CONSTRAINT `fk_answers_session` FOREIGN KEY (`session_id`) REFERENCES `exam_sessions` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_answers_item` FOREIGN KEY (`item_id`) REFERENCES `items` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------- گزارش‌های نهایی ----------
CREATE TABLE IF NOT EXISTS `reports` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `session_id` INT UNSIGNED NOT NULL,
  `patient_id` INT UNSIGNED NOT NULL,
  `center_id` INT UNSIGNED NOT NULL,
  `test_id` INT UNSIGNED NOT NULL,
  `scores` JSON NOT NULL,
  `confidence` JSON NOT NULL,
  `warnings` JSON DEFAULT NULL,
  `warnings_count` INT NOT NULL DEFAULT 0,
  `overall_score` DECIMAL(5,2) NOT NULL DEFAULT 0,
  `overall_confidence` DECIMAL(4,3) NOT NULL DEFAULT 0,
  `flag_count` INT NOT NULL DEFAULT 0,
  `total_items` INT NOT NULL DEFAULT 0,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_reports_session` (`session_id`),
  KEY `idx_reports_center` (`center_id`),
  KEY `idx_reports_patient` (`patient_id`),
  KEY `idx_reports_test` (`test_id`),
  CONSTRAINT `fk_reports_session` FOREIGN KEY (`session_id`) REFERENCES `exam_sessions` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_reports_patient` FOREIGN KEY (`patient_id`) REFERENCES `patients` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_reports_center` FOREIGN KEY (`center_id`) REFERENCES `centers` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------- تنظیمات کلی ----------
CREATE TABLE IF NOT EXISTS `settings` (
  `skey` VARCHAR(100) NOT NULL,
  `svalue` TEXT DEFAULT NULL,
  PRIMARY KEY (`skey`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------- جلسات وب (express-session store) ----------
CREATE TABLE IF NOT EXISTS `web_sessions` (
  `sid` VARCHAR(190) NOT NULL,
  `sess` JSON NOT NULL,
  `expires_at` DATETIME NOT NULL,
  PRIMARY KEY (`sid`),
  KEY `idx_ws_expires` (`expires_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------- metadata نصب ----------
CREATE TABLE IF NOT EXISTS `install_meta` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `installed_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `version` VARCHAR(20) NOT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

SET FOREIGN_KEY_CHECKS = 1;
