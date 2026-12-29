import type { Note, NoteBlog, NoteContent, NoteSummary, View } from './types.ts';

export const MAX_TITLE = 200;
export const MAX_BODY = 200_000;
export const MAX_TAGS = 20;
export const MAX_TAG = 40;

export type NoteRow = {
  id: string;
  title: string;
  body: string;
  tags: string;
  pinned: number;
  version: number;
  created_at: number;
  updated_at: number;
  archived_at: number | null;
  deleted_at: number | null;
  blog: string | null;
};

const COLUMNS = 'id, title, body, tags, pinned, version, created_at, updated_at, archived_at, deleted_at, blog';

const VIEWS: Record<View, string> = {
  active: 'deleted_at IS NULL AND archived_at IS NULL',
  archived: 'deleted_at IS NULL AND archived_at IS NOT NULL',
  trash: 'deleted_at IS NOT NULL',
};

export const isView = (value: string): value is View => Object.hasOwn(VIEWS, value);

export const toNote = (row: NoteRow): Note => ({
  id: row.id,
  title: row.title,
  body: row.body,
  tags: JSON.parse(row.tags),
  pinned: row.pinned === 1,
  version: row.version,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
  archivedAt: row.archived_at,
  deletedAt: row.deleted_at,
  blog: row.blog === null ? null : JSON.parse(row.blog),
});

/** Returns cleaned content, or a message describing the first problem. */
export function parseContent(input: unknown): NoteContent | string {
  if (typeof input !== 'object' || input === null) return 'Expected a JSON object.';
  const { title, body, tags } = input as Record<string, unknown>;
  if (typeof title !== 'string' || typeof body !== 'string' || !Array.isArray(tags)) {
    return 'A note needs a title, a body and a list of tags.';
  }

  const cleanTitle = clean(title).replace(/\s+/g, ' ').trim();
  if (!cleanTitle) return 'The title cannot be empty.';
  if (cleanTitle.length > MAX_TITLE) return `The title is longer than ${MAX_TITLE} characters.`;

  const cleanBody = clean(body);
  if (cleanBody.length > MAX_BODY) return `The note is longer than ${MAX_BODY.toLocaleString('en-US')} characters.`;

  if (!tags.every((tag) => typeof tag === 'string')) return 'Tags must be text.';
  const cleanTags = [...new Set(tags.map((tag) => clean(tag).replace(/[\s,]+/g, ' ').trim().toLowerCase()).filter(Boolean))].sort();
  if (cleanTags.length > MAX_TAGS) return `A note can have at most ${MAX_TAGS} tags.`;
  if (cleanTags.some((tag) => tag.length > MAX_TAG)) return `Tags can be at most ${MAX_TAG} characters.`;

  return { title: cleanTitle, body: cleanBody, tags: cleanTags };
}

// Unix newlines, no NULs and no broken surrogates, so the text survives SQLite, UTF-8 and git unchanged.
const clean = (text: string) => text.toWellFormed().replace(/\r\n?/g, '\n').replaceAll('\0', '');

/** Every query is scoped to one owner; there is no way to reach a note without naming its owner. */
export class NoteStore {
  private readonly db: D1Database;
  private readonly owner: string;

  constructor(db: D1Database, owner: string) {
    this.db = db;
    this.owner = owner;
  }

  async list(view: View, search: string, tag: string): Promise<NoteSummary[]> {
    // instr() rather than LIKE: D1 caps LIKE patterns at 50 bytes, about 16 Devanagari characters.
    const { results } = await this.db
      .prepare(
        `SELECT id, title, substr(body, 1, 200) AS excerpt, tags, pinned, updated_at, blog IS NOT NULL AS is_public
           FROM notes
          WHERE owner_subject = ?1 AND ${VIEWS[view]}
            AND (?2 = '' OR instr(lower(title), lower(?2)) > 0 OR instr(lower(body), lower(?2)) > 0)
            AND (?3 = '' OR EXISTS (SELECT 1 FROM json_each(notes.tags) WHERE value = ?3))
          ORDER BY pinned DESC, updated_at DESC`,
      )
      .bind(this.owner, search, tag)
      .all<Pick<NoteRow, 'id' | 'title' | 'tags' | 'pinned' | 'updated_at'> & { excerpt: string; is_public: number }>();
    return results.map((row) => ({
      id: row.id,
      title: row.title,
      excerpt: row.excerpt,
      tags: JSON.parse(row.tags),
      pinned: row.pinned === 1,
      updatedAt: row.updated_at,
      isPublic: row.is_public === 1,
    }));
  }

  async tags(): Promise<{ name: string; count: number }[]> {
    const { results } = await this.db
      .prepare(
        `SELECT t.value AS name, count(*) AS count
           FROM notes, json_each(notes.tags) t
          WHERE owner_subject = ? AND ${VIEWS.active}
          GROUP BY t.value ORDER BY t.value`,
      )
      .bind(this.owner)
      .all<{ name: string; count: number }>();
    return results;
  }

  async get(id: string): Promise<Note | null> {
    const row = await this.db
      .prepare(`SELECT ${COLUMNS} FROM notes WHERE id = ? AND owner_subject = ?`)
      .bind(id, this.owner)
      .first<NoteRow>();
    return row && toNote(row);
  }

  /**
   * Creates a note under an id chosen by the browser, so repeating a request whose answer was lost cannot create it
   * twice. Null if the id belongs to something this owner cannot see.
   */
  async create(id: string, content: NoteContent): Promise<{ note: Note; conflict: boolean } | null> {
    const now = Date.now();
    const row = await this.db
      .prepare(
        `INSERT INTO notes (id, owner_subject, title, body, tags, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING RETURNING ${COLUMNS}`,
      )
      .bind(id, this.owner, content.title, content.body, JSON.stringify(content.tags), now, now)
      .first<NoteRow>();
    return row ? { note: toNote(row), conflict: false } : this.compare(id, content);
  }

  /** Saves only if nobody changed the note since `version`; otherwise returns the stored note as a conflict. */
  async update(id: string, version: number, content: NoteContent): Promise<{ note: Note; conflict: boolean } | null> {
    const row = await this.db
      .prepare(
        `UPDATE notes SET title = ?, body = ?, tags = ?, updated_at = ?, version = version + 1, unsynced = 1
          WHERE id = ? AND owner_subject = ? AND version = ? AND deleted_at IS NULL RETURNING ${COLUMNS}`,
      )
      .bind(content.title, content.body, JSON.stringify(content.tags), Date.now(), id, this.owner, version)
      .first<NoteRow>();
    return row ? { note: toNote(row), conflict: false } : this.compare(id, content);
  }

  private async compare(id: string, content: NoteContent): Promise<{ note: Note; conflict: boolean } | null> {
    const stored = await this.get(id);
    if (!stored || stored.deletedAt !== null) return null;
    // A retry after a lost response finds its own text already saved. That is not a conflict.
    const same =
      stored.title === content.title && stored.body === content.body && stored.tags.join() === content.tags.join();
    return { note: stored, conflict: !same };
  }

  /** Pinning and archiving leave `version` and `updated_at` alone, so they never conflict with an open editor. */
  async setFlags(id: string, flags: { pinned?: boolean; archived?: boolean }): Promise<Note | null> {
    const row = await this.db
      .prepare(
        `UPDATE notes SET
           pinned = coalesce(?1, pinned),
           archived_at = CASE WHEN ?2 IS NULL THEN archived_at WHEN ?2 = 1 THEN coalesce(archived_at, ?3) END,
           unsynced = 1
          WHERE id = ?4 AND owner_subject = ?5 AND deleted_at IS NULL RETURNING ${COLUMNS}`,
      )
      .bind(toFlag(flags.pinned), toFlag(flags.archived), Date.now(), id, this.owner)
      .first<NoteRow>();
    return row && toNote(row);
  }

  /** Records what is public. Leaves `version` and `updated_at` alone, because the text did not change. */
  async setBlog(id: string, blog: NoteBlog): Promise<Note | null> {
    const row = await this.db
      .prepare(`UPDATE notes SET blog = ?, unsynced = 1 WHERE id = ? AND owner_subject = ? RETURNING ${COLUMNS}`)
      .bind(JSON.stringify(blog), id, this.owner)
      .first<NoteRow>();
    return row && toNote(row);
  }

  async clearBlog(slug: string): Promise<void> {
    await this.db
      .prepare("UPDATE notes SET blog = NULL, unsynced = 1 WHERE owner_subject = ? AND blog ->> '$.slug' = ?")
      .bind(this.owner, slug)
      .run();
  }

  async trash(id: string): Promise<boolean> {
    const { meta } = await this.db
      .prepare('UPDATE notes SET deleted_at = ?, unsynced = 1 WHERE id = ? AND owner_subject = ? AND deleted_at IS NULL')
      .bind(Date.now(), id, this.owner)
      .run();
    return meta.changes > 0;
  }

  async restore(id: string): Promise<boolean> {
    const { meta } = await this.db
      .prepare('UPDATE notes SET deleted_at = NULL, unsynced = 1 WHERE id = ? AND owner_subject = ? AND deleted_at IS NOT NULL')
      .bind(id, this.owner)
      .run();
    return meta.changes > 0;
  }
}

const toFlag = (value: boolean | undefined) => (value === undefined ? null : Number(value));
