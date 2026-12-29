import type { Fetcher } from './auth.ts';
import { backupRepo, gitBlobSha, Repo, SyncError, type FileChange } from './github.ts';
import { imageId } from './image-rules.ts';
import { imageName, readImage, storeImage } from './images.ts';
import { parseNote, serializeNote, type NoteFile } from './note-file.ts';
import { toNote, type NoteRow } from './notes.ts';
import type { LoadPlan, SavePlan, SyncStatus } from './types.ts';

// Syncing only ever runs when the owner presses a button. Nothing here is scheduled.

const FOLDER = 'notes/';
const pathOf = (id: string) => `${FOLDER}${id}.md`;
const isNoteFile = (path: string) => path.startsWith(FOLDER) && path.endsWith('.md');
// Notes link to `../images/<name>`, which works both on GitHub and in the app.
const IMAGES = 'images/';
const imageIdAt = (path: string) => (path.startsWith(IMAGES) ? imageId(path.slice(IMAGES.length)) : null);
// D1 accepts values up to 2 MB.
const MAX_JSON = 600_000;

export async function syncStatus(env: Env, owner: string): Promise<SyncStatus> {
  const [notes, state] = await env.DB.batch<Record<string, number>>([
    env.DB.prepare('SELECT count(*) AS unsynced FROM notes WHERE owner_subject = ? AND unsynced > 0').bind(owner),
    env.DB.prepare('SELECT last_saved_at FROM sync_state WHERE id = 1'),
  ]);
  return {
    repo: env.GITHUB_BACKUP_REPO,
    unsynced: notes!.results[0]!.unsynced!,
    lastSavedAt: state!.results[0]?.last_saved_at ?? null,
  };
}

const listImages = async (env: Env, owner: string) =>
  (await env.DB.prepare('SELECT id, type FROM images WHERE owner_subject = ?').bind(owner).all<{ id: string; type: string }>())
    .results;

/** Notes in the trash, and images only they show, do not belong on GitHub. */
const kept = (rows: NoteRow[]) => rows.filter((row) => row.deleted_at === null);
const isShown = (rows: NoteRow[], imageId: string) => rows.some((row) => row.body.includes(imageId));

// Images travel one per request, because the free plan limits the CPU time and subrequests of each one.

export async function uploadImage(env: Env, fetcher: Fetcher, owner: string, id: string): Promise<void> {
  const image = await readImage(env, owner, id);
  if (!image) throw new SyncError('That image no longer exists. Try again.');
  await (await Repo.connect(backupRepo(env), fetcher)).upload(image.data);
}

export async function downloadImage(env: Env, fetcher: Fetcher, owner: string, id: string): Promise<void> {
  const bytes = await (await Repo.connect(backupRepo(env), fetcher)).readBytes(id);
  if ((await gitBlobSha(bytes)) !== id) throw new SyncError('GitHub returned a damaged image. Try again.');
  await storeImage(env, owner, bytes);
}

/** Says what saving would do, without changing anything. `images` must be uploaded before `saveToGitHub`. */
export async function planSave(env: Env, fetcher: Fetcher, owner: string): Promise<SavePlan> {
  return (await prepareSave(env, fetcher, owner)).plan;
}

/** Makes the repo match the app, in one commit. Includes archived notes. Deleted ones leave the repo at once. */
export async function saveToGitHub(env: Env, fetcher: Fetcher, owner: string, expectedCommit: string): Promise<void> {
  const now = Date.now();
  // 2 means "being saved". An edit made meanwhile sets it back to 1, so it still counts as unsaved afterwards.
  await env.DB.prepare('UPDATE notes SET unsynced = 2 WHERE owner_subject = ? AND unsynced = 1').bind(owner).run();

  const { repo, changes } = await prepareSave(env, fetcher, owner);
  if (repo.head !== expectedCommit) throw new SyncError('GitHub changed since you checked. Try again.', true);
  const commit =
    changes.length > 0 ? await repo.commit(`Save notes (${changes.length} files changed)`, changes) : repo.head;

  await env.DB.batch([
    env.DB.prepare('UPDATE notes SET unsynced = 0 WHERE owner_subject = ? AND unsynced = 2').bind(owner),
    env.DB.prepare(
      `INSERT INTO sync_state (id, last_commit, last_saved_at) VALUES (1, ?1, ?2)
       ON CONFLICT (id) DO UPDATE SET last_commit = ?1, last_saved_at = ?2`,
    ).bind(commit, now),
  ]);
}

async function prepareSave(env: Env, fetcher: Fetcher, owner: string) {
  const repo = await Repo.open(backupRepo(env), fetcher);
  const rows = await readRows(env, owner);
  const stored = [...repo.files.keys()].filter(isNoteFile);
  if (rows.length === 0 && stored.length > 0) {
    throw new SyncError('The app has no notes but GitHub does. Load from GitHub first; nothing was changed.');
  }

  const plan: SavePlan = { commit: repo.head, added: [], updated: [], removed: [], images: [], changedElsewhere: false };
  const changes: FileChange[] = [];
  const notes = kept(rows);
  for (const row of notes) {
    const path = pathOf(row.id);
    const content = serializeNote(toNote(row));
    if (repo.files.get(path) === (await gitBlobSha(content))) continue;
    changes.push({ path, content });
    (repo.files.has(path) ? plan.updated : plan.added).push(row.title);
  }

  const wanted = new Set(notes.map((row) => pathOf(row.id)));
  const removed = stored.filter((path) => !wanted.has(path));
  changes.push(...removed.map((path) => ({ path, sha: null })));
  const trashed = new Map(rows.map((row) => [pathOf(row.id), row.title]));
  // A note the app has never seen may be new, for example pushed from a laptop. Read its title for the warning.
  const texts = await repo.read(removed.filter((path) => !trashed.has(path)).map((path) => repo.files.get(path)!));
  plan.removed = removed.map((path) => {
    const title = trashed.get(path);
    return title === undefined
      ? { title: titleOf(texts.get(repo.files.get(path)!)!) ?? path, onlyOnGitHub: true }
      : { title, onlyOnGitHub: false };
  });

  for (const image of await listImages(env, owner)) {
    const path = IMAGES + imageName(image);
    if (repo.files.has(path) || !isShown(notes, image.id)) continue;
    changes.push({ path, sha: image.id }); // the id is the SHA it gets when uploaded
    plan.images.push(image.id);
  }
  // Decided by the notes, not by the images in the app, so an interrupted load cannot delete one still in use.
  for (const path of repo.files.keys()) {
    const id = imageIdAt(path);
    if (id && !isShown(notes, id)) changes.push({ path, sha: null });
  }

  const lastCommit = await env.DB.prepare('SELECT last_commit FROM sync_state WHERE id = 1').first<string>('last_commit');
  plan.changedElsewhere = stored.length > 0 && repo.head !== lastCommit && changes.length > 0;
  return { repo, changes, plan };
}

function titleOf(text: string): string | null {
  try {
    return parseNote(text).title;
  } catch {
    return null;
  }
}

/** Says what loading would do, without changing anything. */
export async function planLoad(env: Env, fetcher: Fetcher, owner: string): Promise<LoadPlan> {
  return (await compare(env, fetcher, owner)).plan;
}

/** Adds and replaces notes from the repo. Notes that exist only in the app are kept. */
export async function loadFromGitHub(env: Env, fetcher: Fetcher, owner: string, expectedCommit: string): Promise<void> {
  const { plan, incoming, ids } = await compare(env, fetcher, owner);
  if (plan.commit !== expectedCommit) throw new SyncError('GitHub changed since you checked. Try again.', true);

  await env.DB.batch([
    // One statement per chunk, because the free plan limits the number of queries per request.
    ...chunk(incoming).map((json) =>
      env.DB.prepare(
        `INSERT INTO notes (id, owner_subject, title, body, tags, pinned, created_at, updated_at, archived_at, deleted_at, blog)
         SELECT value ->> '$.id', ?2, value ->> '$.title', value ->> '$.body', value -> '$.tags', value ->> '$.pinned',
                value ->> '$.createdAt', value ->> '$.updatedAt', value ->> '$.archivedAt', value ->> '$.deletedAt',
                nullif(value -> '$.blog', 'null')
           FROM json_each(?1) WHERE true
         ON CONFLICT (id) DO UPDATE SET
           title = excluded.title, body = excluded.body, tags = excluded.tags, pinned = excluded.pinned,
           created_at = excluded.created_at, updated_at = excluded.updated_at,
           archived_at = excluded.archived_at, deleted_at = excluded.deleted_at, blog = excluded.blog,
           version = notes.version + 1 -- so an editor still open on the old text gets a conflict
         WHERE notes.owner_subject = excluded.owner_subject`,
      ).bind(json, owner),
    ),
    env.DB.prepare(
      'UPDATE notes SET unsynced = deleted_at IS NULL AND id NOT IN (SELECT value FROM json_each(?)) WHERE owner_subject = ?',
    ).bind(JSON.stringify(ids), owner),
    env.DB.prepare(
      'INSERT INTO sync_state (id, last_commit) VALUES (1, ?1) ON CONFLICT (id) DO UPDATE SET last_commit = ?1',
    ).bind(plan.commit),
  ]);
}

async function compare(env: Env, fetcher: Fetcher, owner: string) {
  const repo = await Repo.open(backupRepo(env), fetcher);
  const local = new Map((await readRows(env, owner)).map((row) => [pathOf(row.id), row]));
  const files = [...repo.files].filter(([path]) => isNoteFile(path));

  const different: [path: string, sha: string][] = [];
  for (const [path, sha] of files) {
    const row = local.get(path);
    if (!row || sha !== (await gitBlobSha(serializeNote(toNote(row))))) different.push([path, sha]);
  }
  const texts = await repo.read(different.map(([, sha]) => sha));

  const plan: LoadPlan = {
    commit: repo.head,
    added: [],
    replaced: [],
    images: await missingImages(env, owner, repo),
  };
  const incoming: NoteFile[] = [];
  for (const [path, sha] of different) {
    const note = parseFile(path, texts.get(sha)!);
    const row = local.get(path);
    // A hand edit can differ only in spacing or tag order, which is no difference once parsed.
    if (row && serializeNote(toNote(row)) === serializeNote(note)) continue;
    incoming.push(note);
    if (row) plan.replaced.push({ title: row.title, unsynced: row.unsynced > 0 });
    else plan.added.push(note.title);
  }
  return { plan, incoming, ids: files.map(([path]) => path.slice(FOLDER.length, -'.md'.length)) };
}

async function missingImages(env: Env, owner: string, repo: Repo): Promise<string[]> {
  const stored = new Set((await listImages(env, owner)).map(({ id }) => id));
  const ids = [...repo.files].map(([path, sha]) => (imageIdAt(path) === sha ? sha : null));
  return ids.filter((id) => id !== null && !stored.has(id)) as string[];
}

function parseFile(path: string, text: string): NoteFile {
  let problem = 'the file name does not match its id';
  try {
    const note = parseNote(text);
    if (pathOf(note.id) === path) return note;
  } catch (err) {
    problem = (err as Error).message;
  }
  throw new SyncError(`Could not read ${path}: ${problem}. Nothing was changed.`);
}

const readRows = async (env: Env, owner: string) =>
  (await env.DB.prepare('SELECT * FROM notes WHERE owner_subject = ?').bind(owner).all<NoteRow & { unsynced: number }>()).results;

/** Splits notes into JSON arrays small enough for one bound value each. */
function chunk(notes: NoteFile[]): string[] {
  const chunks: string[][] = [];
  let size = Infinity;
  for (const note of notes) {
    const json = JSON.stringify(note);
    if (size + json.length > MAX_JSON) {
      chunks.push([]);
      size = 0;
    }
    chunks.at(-1)!.push(json);
    size += json.length;
  }
  return chunks.map((items) => `[${items.join(',')}]`);
}
