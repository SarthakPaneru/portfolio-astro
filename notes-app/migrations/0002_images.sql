CREATE TABLE images (
  id TEXT PRIMARY KEY,       -- git blob SHA of the file, so the same picture is stored once, here and on GitHub
  owner_subject TEXT NOT NULL,
  type TEXT NOT NULL,        -- MIME type, detected from the bytes
  size INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  unused_since INTEGER,      -- set by the daily cleanup when no note shows the image
  data TEXT NOT NULL         -- base64: cheaper than BLOB for a Worker, and what GitHub's API takes
);
