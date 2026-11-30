-- Off the Bench push alerts (Cloudflare D1). No accounts: one row per browser install (random device id).
CREATE TABLE IF NOT EXISTS devices (
  id TEXT PRIMARY KEY,               -- random UUID made on the device
  endpoint TEXT NOT NULL UNIQUE,     -- push service URL
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  prefs TEXT NOT NULL,               -- JSON (alerts, quiet hours, teams, reminded games, sports)
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  test_at INTEGER NOT NULL DEFAULT 0 -- last test push (rate limit)
);
-- Upcoming games per followed team, refreshed from ESPN at most every 12 hours
CREATE TABLE IF NOT EXISTS team_sched (
  team_key TEXT PRIMARY KEY,         -- sport:teamId
  games TEXT NOT NULL,               -- JSON [{id,start,away,home}]
  fetched_at INTEGER NOT NULL
);
-- Last seen state of each followed game (written only when it changes)
CREATE TABLE IF NOT EXISTS games (
  game_key TEXT PRIMARY KEY,         -- sport:eventId
  snap TEXT NOT NULL,                -- JSON snapshot (scores, period, clock, state)
  memo TEXT NOT NULL,                -- JSON (leader, close/final sent, football plays seen)
  done INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);
-- What each device has been sent per game (rate limit + no repeats)
CREATE TABLE IF NOT EXISTS alert_log (
  device_id TEXT NOT NULL,
  game_key TEXT NOT NULL,
  last_at INTEGER NOT NULL,
  count INTEGER NOT NULL,
  kinds TEXT NOT NULL,               -- JSON list of kinds already sent (soon, close, final)
  last_update INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (device_id, game_key)
);
CREATE INDEX IF NOT EXISTS alert_log_game ON alert_log (game_key);
-- Team news (ESPN news feed + injury list) per followed team, checked about every 10 minutes
CREATE TABLE IF NOT EXISTS team_news (
  team_key TEXT PRIMARY KEY,         -- sport:teamId
  seen TEXT,                         -- JSON article ids already looked at (null until seeded)
  inj TEXT,                          -- JSON {playerId: status rank} (null until seeded)
  pending TEXT NOT NULL DEFAULT '[]',-- JSON alertable items from the last 12 hours
  fetched_at INTEGER NOT NULL
);
-- News alerts per device and team (no repeats, daily cap)
CREATE TABLE IF NOT EXISTS news_log (
  device_id TEXT NOT NULL,
  team_key TEXT NOT NULL,
  sent TEXT NOT NULL,                -- JSON item ids handled
  times TEXT NOT NULL,               -- JSON send times (last 24 hours)
  PRIMARY KEY (device_id, team_key)
);
