CREATE TABLE IF NOT EXISTS reactions (
  id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL,
  emoji TEXT NOT NULL,
  user_name TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
