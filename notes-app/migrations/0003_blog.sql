-- Set while a copy of the note is public on the blog: {slug, title, description, tags, publishedOn, noteUpdatedAt}
ALTER TABLE notes ADD COLUMN blog TEXT CHECK (blog IS NULL OR json_valid(blog));
