-- The daily job that used this is gone. Unused images are now removed when the trash is emptied.
ALTER TABLE images DROP COLUMN unused_since;
