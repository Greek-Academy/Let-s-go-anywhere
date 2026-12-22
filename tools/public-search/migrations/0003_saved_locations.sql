-- Shared provider cache and a global lease across Worker isolates/users.
CREATE TABLE IF NOT EXISTS saved_location_cache (
  cache_key TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL,
  result TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS saved_location_gate (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  lease TEXT NOT NULL,
  next_at INTEGER NOT NULL
);
