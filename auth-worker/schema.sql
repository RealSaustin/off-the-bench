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
-- Friends (added Jan 2027). New tables only, so running this file again on the live database is safe.
CREATE TABLE IF NOT EXISTS profiles (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  handle TEXT NOT NULL UNIQUE,         -- lowercase a-z 0-9 _
  share_picks INTEGER NOT NULL DEFAULT 1, -- accepted friends may see picks and record
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS friendships (
  a TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, -- a < b, one row per pair
  b TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  by_id TEXT NOT NULL,                 -- who asked
  ok INTEGER NOT NULL DEFAULT 0,       -- 0 asked, 1 friends
  created_at INTEGER NOT NULL,
  PRIMARY KEY (a, b)
);
CREATE INDEX IF NOT EXISTS friendships_b ON friendships(b);
CREATE TABLE IF NOT EXISTS blocks (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  blocked_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, blocked_id)
);
-- Followed teams, saved games and picks from the Perks app, one JSON blob per person
CREATE TABLE IF NOT EXISTS app_state (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  json TEXT NOT NULL,
  v INTEGER NOT NULL DEFAULT 1,
  updated_at INTEGER NOT NULL
);
-- Live calls (added Jan 2027): one answer per person per question, for the vote split and what friends took
CREATE TABLE IF NOT EXISTS calls (
  g TEXT NOT NULL,
  q TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  o TEXT NOT NULL,
  at INTEGER NOT NULL,
  PRIMARY KEY (g, q, user_id)
);
CREATE INDEX IF NOT EXISTS calls_user ON calls(user_id);
-- Profile photos (added Jan 2027): a small square JPEG the phone already shrank. Only accepted friends can load one.
CREATE TABLE IF NOT EXISTS pics (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  d TEXT NOT NULL,
  v INTEGER NOT NULL
);
