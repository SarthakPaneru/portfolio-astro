import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Fetcher } from '../src/auth.ts';
import { gitBlobSha } from '../src/github.ts';
import type { LoadPlan, Note } from '../src/types.ts';
import { Browser, resetDatabase, signedInBrowser } from './helpers.ts';

beforeEach(resetDatabase);

/** An in-memory private repo behind the few GitHub endpoints the sync uses. */
class FakeGitHub {
  isPrivate = true;
  status = 200;
  truncate = false;
  commits = 1;
  requests = 0;
  files = new Map([['README.md', 'hello']]);
  onCommit = async () => {};
  private pending = new Map<string, string>();

  fetcher: Fetcher = async (input, init) => {
    this.requests += 1;
    const path = String(input).replace('https://api.github.com', '').replace('/repos/owner/notes-backup', '');
    if (this.status !== 200) return Response.json({}, { status: this.status });
    expect(new Headers(init!.headers).get('authorization')).toBe('Bearer github-token');
    const shas = async () => Promise.all([...this.files].map(async ([p, text]) => [p, await gitBlobSha(text), text] as const));
    const head = `commit-${this.commits}`;

    if (path === '') return Response.json({ private: this.isPrivate });
    if (path === '/git/ref/heads/main') return Response.json({ object: { sha: head } });
    if (path === `/git/commits/${head}`) return Response.json({ tree: { sha: 'tree' } });
    if (path === '/git/trees/tree?recursive=1') {
      return Response.json({ tree: (await shas()).map(([path, sha]) => ({ path, type: 'blob', sha })), truncated: false });
    }
    if (path.startsWith('/git/blobs/')) {
      const text = (await shas()).find(([, sha]) => path.endsWith(sha))![2];
      // GitHub wraps base64 in lines.
      return Response.json({ content: new TextEncoder().encode(text).toBase64().replace(/(.{60})/g, '$1\n') });
    }

    const body = JSON.parse(String(init!.body));
    if (path === '/graphql') {
      expect(body.variables).toEqual({ owner: 'owner', name: 'notes-backup' });
      const known = new Map((await shas()).map(([, sha, text]) => [sha, text]));
      const fields = [...body.query.matchAll(/(f\d+): object\(oid: "(\w+)"\)/g)].map(([, name, sha]) => [
        name,
        { text: this.truncate ? known.get(sha)!.slice(0, 5) : known.get(sha), isTruncated: this.truncate },
      ]);
      return Response.json({ data: { repository: Object.fromEntries(fields) } });
    }
    if (path === '/git/trees') {
      this.pending = new Map(this.files);
      for (const { path, content, sha } of body.tree) sha === null ? this.pending.delete(path) : this.pending.set(path, content);
      return Response.json({ sha: 'new-tree' });
    }
    if (path === '/git/commits') {
      await this.onCommit();
      return Response.json({ sha: `commit-${this.commits + 1}` });
    }
    expect([init!.method, path, body.force]).toEqual(['PATCH', '/git/refs/heads/main', false]);
    this.files = this.pending;
    this.commits += 1;
    return Response.json({});
  };

  /** Someone edits a file on github.com. */
  edit(path: string, change: (text: string) => string) {
    this.files.set(path, change(this.files.get(path)!));
    this.commits += 1;
  }
}

async function setup() {
  const github = new FakeGitHub();
  return { github, browser: await signedInBrowser(github.fetcher) };
}
const create = (browser: Browser, body: Record<string, unknown> = {}) =>
  browser.json<Note>('/api/notes', { method: 'POST', body: { title: 'Note', body: '', tags: [], ...body } });
const update = (browser: Browser, note: Note, body: string) =>
  browser.json<Note>(`/api/notes/${note.id}`, { method: 'PUT', body: { ...note, body } });
const save = (browser: Browser, overwrite = false) =>
  browser.request(`/api/sync/save?overwrite=${overwrite}`, { method: 'POST' });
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
    expect(await browser.json('/api/sync')).toEqual({ unsynced: 2, lastSavedAt: null });
    expect((await save(browser)).status).toBe(204);
    expect([...github.files.keys()].sort()).toEqual(['README.md', file(first), file(second)].sort());
    expect(await browser.json('/api/sync')).toEqual({ unsynced: 0, lastSavedAt: expect.any(Number) });

    await save(browser);
    expect(github.commits).toBe(2);

    await update(browser, first, 'two');
    await browser.request(`/api/notes/${second.id}`, { method: 'DELETE' });
    expect(await unsynced(browser)).toBe(2);
    await save(browser);
    expect(github.files.get(file(first))).toContain('two');
    expect(github.files.has(file(second))).toBe(true); // still in the trash

    await env.DB.prepare('DELETE FROM notes WHERE id = ?').bind(second.id).run();
    await save(browser);
    expect(github.files.has(file(second))).toBe(false);
    expect(github.files.get('README.md')).toBe('hello');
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

  it('asks before replacing changes made on GitHub', async () => {
    const { github, browser } = await setup();
    const note = await create(browser, { body: 'original' });
    await save(browser);
    github.edit(file(note), (text) => text.replace('original', 'edited on GitHub'));
    await create(browser);
    expect((await save(browser)).status).toBe(409);
    expect(github.files.get(file(note))).toContain('edited on GitHub');
    expect((await save(browser, true)).status).toBe(204);
    expect(github.files.get(file(note))).toContain('original');
  });

  it('never empties the repo from an empty app', async () => {
    const { github, browser } = await setup();
    const note = await create(browser);
    await save(browser);
    await env.DB.prepare('DELETE FROM notes').run();
    expect((await save(browser, true)).status).toBe(502);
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
    const trashed = await create(browser, { title: 'Trashed' });
    await browser.request(`/api/notes/${trashed.id}`, { method: 'DELETE' });

    const columns = 'id, owner_subject, title, body, tags, pinned, created_at, updated_at, archived_at, deleted_at';
    const everything = () => env.DB.prepare(`SELECT ${columns} FROM notes ORDER BY id`).all().then((r) => r.results);
    const before = await everything();
    await save(browser);

    for (const truncate of [false, true]) {
      github.truncate = truncate;
      await env.DB.batch([env.DB.prepare('DELETE FROM notes'), env.DB.prepare('DELETE FROM sync_state')]);
      expect((await plan(browser)).added).toHaveLength(7);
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
    const [path, text] = [...github.files].find(([path]) => path.startsWith('notes/'))!;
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
