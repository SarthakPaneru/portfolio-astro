-- The one Google account allowed in. Pinned on the first successful sign-in.
CREATE TABLE owner (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  subject TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY, -- SHA-256 of the cookie value, so a database leak exposes no usable session
  owner_subject TEXT NOT NULL,
  email TEXT NOT NULL,         -- display only, never used for authorization
  created_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE TABLE notes (
  id TEXT PRIMARY KEY,
  owner_subject TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  tags TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(tags)), -- JSON array of strings
  pinned INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1, -- bumped on every content change, to detect conflicting edits
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  archived_at INTEGER,
  deleted_at INTEGER,
  unsynced INTEGER NOT NULL DEFAULT 1 -- 0: same as on GitHub, 1: changed here, 2: being saved
);

CREATE INDEX notes_owner_updated ON notes (owner_subject, updated_at DESC);

CREATE TABLE sync_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  last_commit TEXT NOT NULL, -- the backup repo's commit the app last saved or loaded
  last_saved_at INTEGER
);
