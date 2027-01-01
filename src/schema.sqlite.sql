-- سامانه تک‌کلینیکی روان‌کلینیک — اسکیمای SQLite (سازگار با sql.js / بدون نیاز به کامپایل روی cPanel)

CREATE TABLE IF NOT EXISTS settings (
  skey TEXT NOT NULL PRIMARY KEY,
  svalue TEXT,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  role TEXT NOT NULL DEFAULT 'secretary' CHECK (role IN ('admin','psychologist','secretary')),
  full_name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','disabled')),
  failed_logins INTEGER NOT NULL DEFAULT 0,
  locked_until TEXT,
  last_login_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

CREATE TABLE IF NOT EXISTS clients (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  full_name TEXT NOT NULL,
  phone TEXT,
  gender TEXT CHECK (gender IS NULL OR gender IN ('female','male','other')),
  age INTEGER,
  birth_year INTEGER,
  education TEXT,
  marital_status TEXT,
  occupation TEXT,
  notes TEXT,
  consent_at TEXT,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_clients_name ON clients(full_name);
CREATE INDEX IF NOT EXISTS idx_clients_phone ON clients(phone);

CREATE TABLE IF NOT EXISTS couples (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  partner1_client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  partner2_client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  partner1_label TEXT NOT NULL DEFAULT 'نفر اول (خانم / داوطلب ۱)',
  partner2_label TEXT NOT NULL DEFAULT 'نفر دوم (آقا / داوطلب ۲)',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','completed','archived')),
  psychologist_note TEXT,
  locked_at TEXT,
  locked_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_couples_status ON couples(status);

CREATE TABLE IF NOT EXISTS assessments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  couple_id INTEGER REFERENCES couples(id) ON DELETE SET NULL,
  partner_slot INTEGER,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  token_hash TEXT NOT NULL UNIQUE,
  token_enc TEXT,
  seed TEXT NOT NULL,
  order_mode TEXT NOT NULL DEFAULT 'interleaved' CHECK (order_mode IN ('interleaved','sequential')),
  proctor_mode TEXT NOT NULL DEFAULT 'standard' CHECK (proctor_mode IN ('standard','strict')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','in_progress','completed','expired','cancelled')),
  expires_at TEXT NOT NULL,
  device_hash TEXT,
  started_at TEXT,
  last_seen_at TEXT,
  completed_at TEXT,
  current_code TEXT,
  current_shown_at TEXT,
  answered_count INTEGER NOT NULL DEFAULT 0,
  revision_count INTEGER NOT NULL DEFAULT 0,
  tab_switches INTEGER NOT NULL DEFAULT 0,
  proctor_score INTEGER NOT NULL DEFAULT 0,
  validity_status TEXT,
  result_json TEXT,
  psychologist_note TEXT,
  locked_at TEXT,
  locked_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_assess_client ON assessments(client_id);
CREATE INDEX IF NOT EXISTS idx_assess_couple ON assessments(couple_id, partner_slot);
CREATE INDEX IF NOT EXISTS idx_assess_status ON assessments(status);

CREATE TABLE IF NOT EXISTS responses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  assessment_id INTEGER NOT NULL REFERENCES assessments(id) ON DELETE CASCADE,
  seq INTEGER NOT NULL,
  item_code TEXT NOT NULL,
  item_kind TEXT NOT NULL DEFAULT 'neo' CHECK (item_kind IN ('neo','attention')),
  choice INTEGER NOT NULL,
  shown_at TEXT,
  answered_at TEXT,
  rt_ms INTEGER,
  UNIQUE (assessment_id, seq),
  UNIQUE (assessment_id, item_code)
);

CREATE TABLE IF NOT EXISTS proctor_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  assessment_id INTEGER NOT NULL REFERENCES assessments(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'info' CHECK (severity IN ('info','warn','critical')),
  item_code TEXT,
  detail TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_proctor_assess ON proctor_events(assessment_id, id);

CREATE TABLE IF NOT EXISTS sessions (
  sid TEXT NOT NULL PRIMARY KEY,
  data TEXT NOT NULL,
  expires INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_exp ON sessions(expires);

CREATE TABLE IF NOT EXISTS audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_id INTEGER,
  action TEXT NOT NULL,
  target TEXT,
  meta TEXT,
  ip_hash TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(id);
