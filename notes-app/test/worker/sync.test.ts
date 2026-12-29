import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { gitBlobSha } from '../../src/github.ts';
import type { LoadPlan, Note, SavePlan } from '../../src/types.ts';
import { FakeGitHub } from './fake-github.ts';
import { Browser, resetDatabase, signedInBrowser } from './helpers.ts';

beforeEach(resetDatabase);

async function setup() {
  const github = new FakeGitHub();
  return { github, browser: await signedInBrowser(github.fetcher) };
}
const create = (browser: Browser, body: Record<string, unknown> = {}) =>
  browser.json<Note>('/api/notes', { method: 'POST', body: { id: crypto.randomUUID(), title: 'Note', body: '', tags: [], ...body } });
const update = (browser: Browser, note: Note, body: string) =>
  browser.json<Note>(`/api/notes/${note.id}`, { method: 'PUT', body: { ...note, body } });
const planSave = (browser: Browser) => browser.json<SavePlan>('/api/sync/save');
const save = async (browser: Browser, commit?: string) => {
  const check = await browser.request('/api/sync/save');
  if (!check.ok) return check;
  const approved = commit ?? ((await check.json()) as SavePlan).commit;
  return browser.request(`/api/sync/save?commit=${approved}`, { method: 'POST' });
};
const plan = (browser: Browser) => browser.json<LoadPlan>('/api/sync/load');
const load = async (browser: Browser, commit?: string) =>
  browser.request(`/api/sync/load?commit=${commit ?? (await plan(browser)).commit}`, { method: 'POST' });
const unsynced = async (browser: Browser) => (await browser.json('/api/sync')).unsynced;
const file = (note: Note) => `notes/${note.id}.md`;

describe('saving to GitHub', () => {
  it('computes the same blob ids as git', async () => {
    expect(await gitBlobSha('hello\n')).toBe('ce013625030ba8dba906f756967f9e9ca394464a');
  });

  it('commits new, changed and purged notes, and nothing when nothing changed', async () => {
    const { github, browser } = await setup();
    const first = await create(browser, { title: 'First', body: 'one' });
    const second = await create(browser, { title: 'Second' });
    expect(await browser.json('/api/sync')).toEqual({ repo: 'owner/notes-backup', unsynced: 2, lastSavedAt: null });
    expect((await save(browser)).status).toBe(204);
    expect([...github.files.keys()].sort()).toEqual(['README.md', file(first), file(second)].sort());
    expect(await browser.json('/api/sync')).toMatchObject({ unsynced: 0, lastSavedAt: expect.any(Number) });

    await save(browser);
    expect(github.commits).toBe(2);

    await update(browser, first, 'two');
    await browser.request(`/api/notes/${second.id}`, { method: 'DELETE' });
    expect(await unsynced(browser)).toBe(2);
    await save(browser);
    expect(github.files.get(file(first))).toContain('two');
    expect(github.files.has(file(second))).toBe(false);
    expect(github.files.get('README.md')).toBe('hello');
    expect(await unsynced(browser)).toBe(0);

    // Loading leaves it in the trash, and taking it out of the trash puts it back on GitHub.
    await load(browser);
    expect((await browser.json(`/api/notes/${second.id}`)).deletedAt).not.toBeNull();
    expect(await unsynced(browser)).toBe(0);
    await browser.request(`/api/notes/${second.id}/restore`, { method: 'POST' });
    await save(browser);
    expect(github.files.has(file(second))).toBe(true);
  });

  it('empties GitHub when every note was deleted on purpose', async () => {
    const { github, browser } = await setup();
    const note = await create(browser);
    await save(browser);
    await browser.request(`/api/notes/${note.id}`, { method: 'DELETE' });
    expect((await save(browser)).status).toBe(204);
    expect([...github.files.keys()]).toEqual(['README.md']);
  });

  it('never contacts GitHub unless asked', async () => {
    const { github, browser } = await setup();
    await update(browser, await create(browser), 'edited');
    await browser.json('/api/sync');
    expect(github.requests).toBe(0);
  });

  it('still counts an edit made while saving as unsaved', async () => {
    const { github, browser } = await setup();
    const note = await create(browser);
    github.onCommit = async () => void (await update(browser, note, 'typed during the save'));
    await save(browser);
    expect(await unsynced(browser)).toBe(1);
  });

  it('says what it would do, and does nothing until approved', async () => {
    const { github, browser } = await setup();
    const [changed, deleted] = [await create(browser, { title: 'Changed' }), await create(browser, { title: 'Deleted' })];
    await create(browser, { title: 'Same' });
    await save(browser);
    await update(browser, changed, 'new text');
    await browser.request(`/api/notes/${deleted.id}`, { method: 'DELETE' });
    await create(browser, { title: 'New' });

    const before = new Map(github.files);
    expect(await planSave(browser)).toEqual({
      commit: 'commit-2',
      added: ['New'],
      updated: ['Changed'],
      removed: [{ title: 'Deleted', onlyOnGitHub: false }],
      images: [],
      changedElsewhere: false,
    });
    expect(github.files).toEqual(before);
    expect(await unsynced(browser)).toBe(3);

    await save(browser);
    expect(await planSave(browser)).toMatchObject({ added: [], updated: [], removed: [], changedElsewhere: false });
  });

  it('names notes that were pushed to GitHub but never loaded, before removing them', async () => {
    const { github, browser } = await setup();
    const note = await create(browser, { title: 'Known' });
    await save(browser);
    const other = note.id.replace(/^.{8}/, '12345678');
    const known = github.files.get(file(note)) as string;
    github.files.set(`notes/${other}.md`, known.replace(note.id, other).replace('"Known"', '"Pushed from laptop"'));
    github.files.set('notes/broken.md', 'no header');
    github.commits += 1;

    expect(await planSave(browser)).toMatchObject({
      removed: [
        { title: 'Pushed from laptop', onlyOnGitHub: true },
        { title: 'notes/broken.md', onlyOnGitHub: true },
      ],
      changedElsewhere: true,
    });
    expect(github.files.has(`notes/${other}.md`)).toBe(true);
  });

  it('refuses if GitHub changed after the plan was shown', async () => {
    const { github, browser } = await setup();
    const note = await create(browser, { body: 'original' });
    await save(browser);
    const { commit } = await planSave(browser);
    github.edit(file(note), (text) => text.replace('original', 'edited on GitHub'));
    expect((await save(browser, commit)).status).toBe(409);
    expect((await browser.request('/api/sync/save', { method: 'POST' })).status).toBe(409);
    expect(github.files.get(file(note))).toContain('edited on GitHub');

    expect(await planSave(browser)).toMatchObject({ updated: ['Note'], changedElsewhere: true });
    expect((await save(browser)).status).toBe(204); // approved with that warning
    expect(github.files.get(file(note))).toContain('original');
  });

  it('never empties the repo from an empty app', async () => {
    const { github, browser } = await setup();
    const note = await create(browser);
    await save(browser);
    await env.DB.prepare('DELETE FROM notes').run();
    expect((await save(browser)).status).toBe(502);
    expect(github.files.has(file(note))).toBe(true);
  });

  it('syncs nothing with a public repo, in either direction', async () => {
    const { github, browser } = await setup();
    github.isPrivate = false;
    const note = await create(browser);
    const response = await save(browser);
    expect(response.status).toBe(502);
    expect(await response.text()).toContain('not private');
    expect(github.files.has(file(note))).toBe(false);
    expect((await browser.request('/api/sync/load')).status).toBe(502);
  });

  it('explains failures and keeps notes marked unsaved', async () => {
    const { github, browser } = await setup();
    await create(browser);
    github.status = 401;
    const response = await save(browser);
    expect(await response.json()).toEqual({ error: 'GitHub returned 401: the token is invalid or expired.' });
    expect(response.headers.get('cache-control')).toContain('no-store');
    expect(await unsynced(browser)).toBe(1);
  });
});

describe('loading from GitHub', () => {
  it('restores a lost database exactly, including long and awkward text', async () => {
    const { github, browser } = await setup();
    await create(browser, { title: `It's "quoted": --- 🎉`, body: "---\nid: \"x\"\n---\n\n'); DROP TABLE notes; --\n\n", tags: ["o'clock", 'नेपाली'] });
    for (let i = 0; i < 4; i++) await create(browser, { title: `Long ${i}`, body: `x${"🎉'क\n".repeat(39_000)}` });
    const archived = await create(browser, { title: 'Archived' });
    await browser.json(`/api/notes/${archived.id}`, { method: 'PATCH', body: { archived: true, pinned: true } });

    const columns = 'id, owner_subject, title, body, tags, pinned, created_at, updated_at, archived_at, deleted_at';
    const everything = () => env.DB.prepare(`SELECT ${columns} FROM notes ORDER BY id`).all().then((r) => r.results);
    const before = await everything();
    await save(browser);

    for (const truncate of [false, true]) {
      github.truncate = truncate;
      await env.DB.batch([env.DB.prepare('DELETE FROM notes'), env.DB.prepare('DELETE FROM sync_state')]);
      expect((await plan(browser)).added).toHaveLength(6);
      expect((await load(browser)).status).toBe(204);
      expect(await everything()).toEqual(before);
      expect(await unsynced(browser)).toBe(0);
    }
    const { commits } = github;
    expect((await save(browser)).status).toBe(204); // in step again, so nothing to ask or commit
    expect(github.commits).toBe(commits);
  });

  it('shows what would change, and changes nothing until confirmed', async () => {
    const { github, browser } = await setup();
    const clean = await create(browser, { title: 'Clean' });
    const edited = await create(browser, { title: 'Edited in both' });
    await save(browser);
    for (const note of [clean, edited]) github.edit(file(note), (text) => `${text}from GitHub\n`);
    await update(browser, edited, 'from the app');
    const local = await create(browser, { title: 'Only here' });

    const proposal = await plan(browser);
    expect(proposal.added).toEqual([]);
    expect(proposal.replaced).toHaveLength(2);
    expect(proposal.replaced).toContainEqual({ title: 'Clean', unsynced: false });
    expect(proposal.replaced).toContainEqual({ title: 'Edited in both', unsynced: true });
    expect((await browser.json(`/api/notes/${edited.id}`)).body).toBe('from the app');

    expect((await load(browser, proposal.commit)).status).toBe(204);
    expect((await browser.json(`/api/notes/${edited.id}`)).body).toContain('from GitHub');
    expect((await browser.json(`/api/notes/${local.id}`)).title).toBe('Only here');
    expect(await unsynced(browser)).toBe(1); // the note that is only here

    // An editor still open on the old text must not silently overwrite what was loaded.
    const stale = await browser.request(`/api/notes/${clean.id}`, { method: 'PUT', body: { ...clean, body: 'stale' } });
    expect(stale.status).toBe(409);
  });

  it('refuses if GitHub changed after the plan was shown', async () => {
    const { github, browser } = await setup();
    const note = await create(browser, { body: 'original' });
    await save(browser);
    const { commit } = await plan(browser);
    github.edit(file(note), (text) => text.replace('original', 'newer'));
    expect((await load(browser, commit)).status).toBe(409);
    expect((await browser.json(`/api/notes/${note.id}`)).body).toBe('original');
  });

  it.each([
    ['a missing header', () => 'just text'],
    ['an unquoted title', (text: string) => text.replace('"Note"', 'Note')],
    ['an empty title', (text: string) => text.replace('"Note"', '""')],
    ['a changed id', (text: string) => text.replace(/id: "\w{8}/, 'id: "00000000')],
    ['a bad date', (text: string) => text.replace(/updatedAt: \d+/, 'updatedAt: "today"')],
  ])('changes nothing when a file has %s', async (_name, breakIt) => {
    const { github, browser } = await setup();
    const [broken, other] = [await create(browser), await create(browser)];
    await save(browser);
    github.edit(file(broken), breakIt);
    github.edit(file(other), (text) => `${text}more\n`);
    const response = await browser.request('/api/sync/load');
    expect(response.status).toBe(502);
    expect(await response.text()).toContain(file(broken));
    expect((await browser.json(`/api/notes/${other.id}`)).body).toBe('');
  });

  it("cannot replace another owner's note", async () => {
    const { github, browser } = await setup();
    const note = await create(browser, { body: 'original' });
    await save(browser);
    await env.DB.prepare("UPDATE notes SET owner_subject = 'someone-else'").run();
    github.edit(file(note), (text) => text.replace('original', 'replaced'));
    await load(browser);
    expect(await env.DB.prepare('SELECT body FROM notes').first('body')).toBe('original');
  });

  it('reads many notes with few requests', async () => {
    const { github, browser } = await setup();
    await create(browser, { title: 'n' });
    await save(browser);
    const [path, text] = [...github.files].find(([path]) => path.startsWith('notes/')) as [string, string];
    const id = path.slice(6, -3);
    for (let i = 0; i < 120; i++) {
      const next = id.slice(0, -3) + i.toString(16).padStart(3, '0');
      github.files.set(`notes/${next}.md`, text.replace(id, next));
    }
    github.commits += 1;
    github.requests = 0;
    const { added } = await plan(browser);
    expect(added.length).toBeGreaterThanOrEqual(119);
    expect(github.requests).toBeLessThan(10);
  });
});
