import { parseContent } from './notes.ts';
import type { Note } from './types.ts';

const FIELDS = ['id', 'title', 'tags', 'pinned', 'createdAt', 'updatedAt', 'archivedAt', 'deletedAt'] as const;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

/** A note as stored on GitHub. `version` stays out: it only orders saves inside the app. */
export type NoteFile = Omit<Note, 'version'>;

/** Markdown with front matter. Values are JSON, which is also valid YAML. */
export function serializeNote(note: NoteFile): string {
  const front = FIELDS.map((field) => `${field}: ${JSON.stringify(note[field])}`).join('\n');
  return `---\n${front}\n---\n\n${note.body}\n`;
}

/** Reads a file that may have been edited by hand on GitHub. Throws a readable message if it is not a valid note. */
export function parseNote(file: string): NoteFile {
  const match = /^---\n([\s\S]*?)\n---\n\n?([\s\S]*?)\n?$/.exec(file.replace(/\r\n/g, '\n'));
  if (!match) throw new Error('the header between the --- lines is missing');

  const front: Record<string, unknown> = {};
  for (const line of match[1]!.split('\n')) {
    const colon = line.indexOf(':');
    const name = line.slice(0, colon).trim();
    try {
      front[name] = JSON.parse(line.slice(colon + 1));
    } catch {
      throw new Error(`the value of "${name}" is not valid; text needs double quotes`);
    }
  }

  const { id, pinned, createdAt, updatedAt, archivedAt, deletedAt } = front;
  if (typeof id !== 'string' || !UUID.test(id)) throw new Error('the id is not valid');
  if (typeof pinned !== 'boolean') throw new Error('"pinned" must be true or false');
  if (!isTime(createdAt) || !isTime(updatedAt)) throw new Error('"createdAt" and "updatedAt" must be numbers');
  if (!isTimeOrNull(archivedAt) || !isTimeOrNull(deletedAt)) {
    throw new Error('"archivedAt" and "deletedAt" must be numbers or null');
  }
  const content = parseContent({ title: front.title, tags: front.tags, body: match[2]! });
  if (typeof content === 'string') throw new Error(content);
  return { id, ...content, pinned, createdAt, updatedAt, archivedAt, deletedAt };
}

const isTime = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0;
const isTimeOrNull = (value: unknown): value is number | null => value === null || isTime(value);
