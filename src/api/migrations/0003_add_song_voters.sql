CREATE TABLE IF NOT EXISTS song_voters (
  id TEXT PRIMARY KEY,
  song_id TEXT NOT NULL,
  voter_token TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
