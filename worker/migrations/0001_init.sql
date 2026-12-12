CREATE TABLE IF NOT EXISTS rooms (
  code TEXT PRIMARY KEY,
  status TEXT NOT NULL DEFAULT 'waiting',
  rows TEXT NOT NULL,
  turn INTEGER NOT NULL DEFAULT 0,
  winner INTEGER,
  taken TEXT NOT NULL,
  wins TEXT NOT NULL DEFAULT '[0,0]',
  last_move TEXT,
  move_count INTEGER NOT NULL DEFAULT 0,
  round INTEGER NOT NULL DEFAULT 0,
  revision INTEGER NOT NULL DEFAULT 0,
  rematch0 INTEGER NOT NULL DEFAULT 0,
  rematch1 INTEGER NOT NULL DEFAULT 0,
  p0_id TEXT NOT NULL,
  p0_name TEXT NOT NULL,
  p0_photo TEXT,
  p1_id TEXT,
  p1_name TEXT,
  p1_photo TEXT,
  close_reason TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_rooms_p0 ON rooms (p0_id);
CREATE INDEX IF NOT EXISTS idx_rooms_p1 ON rooms (p1_id);
CREATE INDEX IF NOT EXISTS idx_rooms_updated ON rooms (updated_at);

CREATE TABLE IF NOT EXISTS queue (
  user_id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  photo TEXT,
  since INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_queue_since ON queue (since);
