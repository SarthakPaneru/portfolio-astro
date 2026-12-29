import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Note, NoteSummary } from '../../src/types.ts';
import { Browser, resetDatabase, signedInBrowser } from './helpers.ts';

beforeEach(resetDatabase);

const draft = (overrides = {}) => ({ title: 'Secret plan', body: 'body text', tags: [], ...overrides });
const create = (browser: Browser, overrides = {}) =>
  browser.json<Note>('/api/notes', { method: 'POST', body: { id: crypto.randomUUID(), ...draft(overrides) } });
const titles = async (browser: Browser, query = '') =>
  (await browser.json<NoteSummary[]>(`/api/notes${query}`)).map((note) => note.title);

const ROUTES: [string, string][] = [
  ['GET', '/api/session'],
  ['GET', '/api/notes'],
  ['GET', '/api/tags'],
  ['GET', '/api/sync'],
  ['GET', '/api/sync/load'],
  ['GET', '/api/notes/ID'],
  ['GET', `/images/${'a'.repeat(40)}.png`],
  ['GET', '/api/sync/save'],
  ['POST', '/api/images'],
  ['POST', `/api/sync/save/images/${'a'.repeat(40)}`],
  ['POST', `/api/sync/load/images/${'a'.repeat(40)}`],
  ['GET', '/api/blog'],
  ['PUT', '/api/notes/ID/blog'],
  ['POST', `/api/blog/images/${'a'.repeat(40)}`],
  ['DELETE', '/api/blog/some-post'],
  ['POST', '/api/notes'],
  ['PUT', '/api/notes/ID'],
  ['PATCH', '/api/notes/ID'],
  ['DELETE', '/api/notes/ID'],
  ['POST', '/api/notes/ID/restore'],
  ['DELETE', '/api/trash'],
  ['DELETE', '/api/trash/ID'],
  ['POST', '/api/sync/save'],
  ['POST', '/api/sync/load'],
  ['POST', '/api/logout'],
];

describe('access control', () => {
  it.each(ROUTES)('%s %s needs a session', async (method, path) => {
    const note = await create(await signedInBrowser());
    const visitor = new Browser();
    const body = method === 'GET' ? undefined : draft({ version: 1, pinned: true });
    const url = path.replace('ID', note.id);
    for (const cookie of [undefined, 'guessed-value']) {
      if (cookie) visitor.cookies.set('__Host-session', cookie);
      const response = await visitor.request(url, { method, body });
      expect(response.status).toBe(401);
      expect(await response.text()).not.toContain('Secret plan');
    }
    expect(await env.DB.prepare('SELECT version, pinned, deleted_at FROM notes').first()).toEqual({
      version: 1,
      pinned: 0,
      deleted_at: null,
    });
  });

  it.each(ROUTES.filter(([method]) => method !== 'GET'))('%s %s rejects other origins', async (method, path) => {
    const browser = await signedInBrowser();
    const note = await create(browser);
    const origins: Record<string, string>[] = [
      { origin: 'https://sarthakpaneru.com.np', 'sec-fetch-site': 'same-site' },
      { origin: 'https://evil.example' },
      { origin: 'null' },
    ];
    for (const headers of origins) {
      const response = await browser.request(path.replace('ID', note.id), { method, body: draft({ version: 1 }), headers });
      expect(response.status).toBe(403);
    }
  });

  it('blocks reads started by another site', async () => {
    const browser = await signedInBrowser();
    expect((await browser.request('/api/notes', { headers: { 'sec-fetch-site': 'same-site' } })).status).toBe(403);
  });

  it("never touches another owner's note, even with its id", async () => {
    const browser = await signedInBrowser();
    const note = await create(browser);
    await env.DB.prepare("UPDATE notes SET owner_subject = 'someone-else'").run();
    const url = `/api/notes/${note.id}`;
    expect((await browser.request(url)).status).toBe(404);
    expect((await browser.request(url, { method: 'PUT', body: draft({ version: 1 }) })).status).toBe(404);
    expect((await browser.request(url, { method: 'PATCH', body: { pinned: true } })).status).toBe(404);
    expect((await browser.request(url, { method: 'DELETE' })).status).toBe(404);
    expect((await browser.request(`${url}/restore`, { method: 'POST' })).status).toBe(404);
    expect(await titles(browser)).toEqual([]);
    expect(await browser.json('/api/tags')).toEqual([]);
  });

  it('sends signed-out visitors to sign in and keeps notes out of the page itself', async () => {
    const response = await new Browser().request('/');
    expect(response.headers.get('location')).toBe('/login');
    const browser = await signedInBrowser();
    await create(browser);
    expect(await (await browser.request('/')).text()).not.toContain('Secret plan');
  });

  it('marks every response private, unindexed and locked down', async () => {
    const browser = await signedInBrowser();
    for (const path of ['/', '/login', '/api/notes', '/api/nope', '/nope']) {
      const { headers } = await browser.request(path);
      expect(headers.get('cache-control')).toBe('private, no-store, no-transform');
      expect(headers.get('x-robots-tag')).toContain('noindex');
      expect(headers.get('content-security-policy')).toContain("default-src 'none'");
      expect(headers.get('access-control-allow-origin')).toBeNull();
    }
  });

  it('can be switched off', async () => {
    const browser = await signedInBrowser(undefined, { NOTES_ENABLED: 'true' });
    const off = new Browser({ env: { NOTES_ENABLED: 'false' } });
    for (const [name, value] of browser.cookies) off.cookies.set(name, value);
    for (const path of ['/', '/login', '/auth/login', '/api/notes']) expect((await off.request(path)).status).toBe(503);
  });
});

describe('notes', () => {
  it('creates, reads and updates, normalising input', async () => {
    const browser = await signedInBrowser();
    const note = await create(browser, { title: '  Two\n words ', body: 'a\r\nb\0', tags: ['Linux', ' linux ', 'a,b', ''] });
    expect(note).toMatchObject({ title: 'Two words', body: 'a\nb', tags: ['a b', 'linux'], version: 1, pinned: false });

    const saved = await browser.json<Note>(`/api/notes/${note.id}`, { method: 'PUT', body: draft({ version: 1, body: 'नयाँ 🎉' }) });
    expect(saved).toMatchObject({ body: 'नयाँ 🎉', version: 2 });
    expect(await browser.json(`/api/notes/${note.id}`)).toEqual(saved);
  });

  it('refuses to overwrite a newer version, but accepts a repeated save', async () => {
    const browser = await signedInBrowser();
    const { id } = await create(browser);
    const save = (version: number, body: string) =>
      browser.request(`/api/notes/${id}`, { method: 'PUT', body: draft({ version, body }) });
    expect((await save(1, 'laptop')).status).toBe(200);
    expect((await save(1, 'laptop')).status).toBe(200); // the first response was lost
    const conflict = await save(1, 'phone');
    expect(conflict.status).toBe(409);
    expect(await conflict.json()).toMatchObject({ current: { body: 'laptop', version: 2 } });
  });

  it('creates a note once, even if the request is repeated', async () => {
    const browser = await signedInBrowser();
    const id = crypto.randomUUID();
    const post = (body: object) => browser.request('/api/notes', { method: 'POST', body: { id, ...body } });
    expect((await post(draft())).status).toBe(201);
    expect((await post(draft())).status).toBe(201); // the first response was lost
    expect((await post(draft({ body: 'different' }))).status).toBe(409);
    expect(await titles(browser)).toEqual(['Secret plan']);

    await env.DB.prepare("UPDATE notes SET owner_subject = 'someone-else'").run();
    const other = await post(draft());
    expect(other.status).toBe(404);
    expect(await other.text()).not.toContain('Secret plan');
    expect((await browser.request('/api/notes', { method: 'POST', body: { ...draft(), id: '../x' } })).status).toBe(400);
  });

  it.each([
    ['no title', draft({ title: '  ' })],
    ['a long title', draft({ title: 'x'.repeat(201) })],
    ['a long body', draft({ body: 'x'.repeat(200_001) })],
    ['non-text tags', draft({ tags: [1] })],
    ['too many tags', draft({ tags: Array.from({ length: 21 }, (_, i) => `t${i}`) })],
    ['the wrong shape', ['nope']],
  ])('rejects %s', async (_name, body) => {
    const browser = await signedInBrowser();
    expect((await browser.request('/api/notes', { method: 'POST', body })).status).toBe(400);
  });

  it('accepts the longest Nepali note and rejects oversized requests', async () => {
    const browser = await signedInBrowser();
    expect((await create(browser, { body: 'क'.repeat(200_000) })).body).toHaveLength(200_000);
    expect((await browser.request('/api/notes', { method: 'POST', body: draft({ body: 'x'.repeat(1_600_000) }) })).status).toBe(413);
  });

  it('lists pinned first then newest, and searches text and tags literally', async () => {
    const browser = await signedInBrowser();
    const roadmap = await create(browser, { title: 'Roadmap', body: '100% done', tags: ['plan'] });
    await env.DB.prepare('UPDATE notes SET updated_at = 1').run();
    await create(browser, { title: 'Week 1', body: "it's नेपाली भाषामा लेखिएको लामो नोट", tags: ['log', 'linux'] });
    await create(browser, { title: 'Week 2', body: '1000 done', tags: ['log'] });
    await env.DB.prepare("UPDATE notes SET updated_at = 2 WHERE title = 'Week 1'").run();

    expect(await titles(browser)).toEqual(['Week 2', 'Week 1', 'Roadmap']);
    await browser.json(`/api/notes/${roadmap.id}`, { method: 'PATCH', body: { pinned: true } });
    expect(await titles(browser)).toEqual(['Roadmap', 'Week 2', 'Week 1']);

    expect(await titles(browser, '?q=100%25')).toEqual(['Roadmap']);
    expect(await titles(browser, `?q=${encodeURIComponent("it's नेपाली भाषामा लेखिएको")}`)).toEqual(['Week 1']);
    expect(await titles(browser, '?q=WEEK')).toEqual(['Week 2', 'Week 1']);
    expect(await titles(browser, '?tag=log&q=1000')).toEqual(['Week 2']);
    expect(await browser.json('/api/tags')).toEqual([
      { name: 'linux', count: 1 },
      { name: 'log', count: 2 },
      { name: 'plan', count: 1 },
    ]);
  });

  it('archives without counting as an edit', async () => {
    const browser = await signedInBrowser();
    const note = await create(browser);
    const archived = await browser.json<Note>(`/api/notes/${note.id}`, { method: 'PATCH', body: { archived: true } });
    expect(archived).toMatchObject({ version: 1, updatedAt: note.updatedAt });
    expect(await titles(browser)).toEqual([]);
    expect(await titles(browser, '?view=archived')).toEqual(['Secret plan']);
    await browser.json(`/api/notes/${note.id}`, { method: 'PATCH', body: { archived: false } });
    expect(await titles(browser)).toEqual(['Secret plan']);
  });

  it('keeps deleted notes in the trash until they are restored or deleted forever', async () => {
    const browser = await signedInBrowser();
    const [first, second, active] = [await create(browser), await create(browser, { title: 'Second' }), await create(browser, { title: 'Active' })];
    const remove = (path: string) => browser.request(path, { method: 'DELETE' });
    expect((await remove(`/api/notes/${first.id}`)).status).toBe(204);
    expect(await titles(browser, '?view=trash')).toEqual(['Secret plan']);
    expect((await browser.request(`/api/notes/${first.id}`, { method: 'PUT', body: draft({ version: 1 }) })).status).toBe(404);
    expect((await browser.request(`/api/notes/${first.id}/restore`, { method: 'POST' })).status).toBe(204);

    expect((await remove(`/api/trash/${active.id}`)).status).toBe(404); // only from the trash
    await remove(`/api/notes/${first.id}`);
    await remove(`/api/notes/${second.id}`);
    expect((await remove(`/api/trash/${first.id}`)).status).toBe(204);
    expect(await titles(browser, '?view=trash')).toEqual(['Second']);

    await env.DB.prepare("INSERT INTO notes (id, owner_subject, title, created_at, updated_at, deleted_at) VALUES ('x', 'someone-else', 'Theirs', 1, 1, 1)").run();
    expect((await remove('/api/trash/x')).status).toBe(404);
    expect((await remove('/api/trash')).status).toBe(204);
    expect(await titles(browser, '?view=trash')).toEqual([]);
    expect(await titles(browser)).toEqual(['Active']);
    expect(await env.DB.prepare("SELECT count(*) AS n FROM notes WHERE id = 'x'").first('n')).toBe(1);
  });
});
