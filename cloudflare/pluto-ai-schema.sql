CREATE TABLE IF NOT EXISTS pluto_observation_sessions (
  id TEXT PRIMARY KEY,
  owner_email TEXT NOT NULL,
  mint TEXT NOT NULL,
  usd_size REAL NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('active', 'stopped', 'completed')),
  started_at INTEGER NOT NULL,
  ends_at INTEGER NOT NULL,
  sample_count INTEGER NOT NULL DEFAULT 0,
  last_sample_at INTEGER,
  last_error TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_pluto_sessions_due
  ON pluto_observation_sessions(status, ends_at, last_sample_at);
CREATE INDEX IF NOT EXISTS idx_pluto_sessions_owner
  ON pluto_observation_sessions(owner_email, created_at);
CREATE TABLE IF NOT EXISTS pluto_observations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id TEXT NOT NULL REFERENCES pluto_observation_sessions(id),
  sampled_at INTEGER NOT NULL,
  mint TEXT NOT NULL,
  usd_size REAL NOT NULL,
  token_price_usd REAL NOT NULL,
  token_decimals INTEGER NOT NULL,
  token_amount_raw TEXT NOT NULL,
  output_usd REAL NOT NULL,
  price_impact REAL NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_pluto_observations_session
  ON pluto_observations(session_id, sampled_at);
