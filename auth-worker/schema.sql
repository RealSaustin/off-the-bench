-- otb-auth: accounts for Off the Bench (own D1 database "otb-auth")
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,          -- lowercased
  email_verified INTEGER NOT NULL DEFAULT 0,
  name TEXT,
  avatar TEXT,
  pw_hash TEXT,                        -- pbkdf2$sha256$<iter>$<salt>$<hash>, null for Google only accounts
  google_sub TEXT UNIQUE,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,         -- sha256 of the bearer token; the token itself is never stored
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  last_seen INTEGER NOT NULL,
  ua TEXT
);
CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);
CREATE TABLE IF NOT EXISTS saved_teams (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  sport TEXT NOT NULL,
  team_id TEXT NOT NULL,
  abbr TEXT NOT NULL,
  name TEXT NOT NULL,
  logo TEXT,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, sport, team_id)
);
CREATE TABLE IF NOT EXISTS saved_slips (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  json TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS alert_prefs (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  json TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS reset_tokens (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL,
  used INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS rate_limits (
  k TEXT PRIMARY KEY,                  -- action:sha256(ip or email)
  n INTEGER NOT NULL,
  reset_at INTEGER NOT NULL
);
