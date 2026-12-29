import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import type { BlogFile, Note } from '../../src/types.ts';
import { FakeGitHub } from './fake-github.ts';
import { Browser, resetDatabase, signedInBrowser } from './helpers.ts';

beforeEach(resetDatabase);

const FOLDER = 'src/content/blog/';
const png = (fill: number) => new Uint8Array(500).fill(fill).map((byte, i) => [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a][i] ?? byte);

async function setup() {
  const site = new FakeGitHub('owner/site', 'blog-token');
  site.isPrivate = false;
  site.files = new Map([
    ['src/site.config.ts', 'config'],
    [`${FOLDER}guide.mdx`, '---\ntitle: Guide\n---\n\nhi'],
  ]);
  return { site, browser: await signedInBrowser(site.fetcher) };
}
const create = (browser: Browser, body = 'secret words') =>
  browser.json<Note>('/api/notes', { method: 'POST', body: { id: crypto.randomUUID(), title: 'My note', body, tags: ['private-tag'] } });
const post = (overrides = {}) => ({ slug: 'my-post', title: 'My post', description: 'About it', tags: ['linux'], body: 'public words', ...overrides });
const publish = (browser: Browser, note: Note, overrides = {}) =>
  browser.request(`/api/notes/${note.id}/blog`, { method: 'PUT', body: { ...post(overrides), noteUpdatedAt: note.updatedAt } });
const get = (browser: Browser, note: Note) => browser.json<Note>(`/api/notes/${note.id}`);
const uploadImage = async (browser: Browser, fill: number) => {
  const { name } = (await (await browser.request('/api/images', { method: 'POST', body: png(fill) })).json()) as { name: string };
  await browser.request(`/api/blog/images/${name.slice(0, 40)}`, { method: 'POST' });
  return name;
};

describe('publishing', () => {
  it('writes only what was previewed, and only when asked', async () => {
    const { site, browser } = await setup();
    const note = await create(browser);
    expect(site.requests).toBe(0);

    expect((await publish(browser, note, { title: 'It\'s "new": --- #1' })).status).toBe(200);
    const file = site.files.get(`${FOLDER}my-post.md`) as string;
    expect(file).toMatch(
      /^---\ntitle: "It's \\"new\\": --- #1"\ndescription: "About it"\npubDate: "\d{4}-\d\d-\d\d"\ntags: \["linux"\]\n---\n\npublic words\n$/,
    );
    for (const secret of ['secret words', 'My note', 'private-tag', note.id]) expect(file).not.toContain(secret);
    expect(site.files.size).toBe(3);
  });

  it('keeps later edits private until the post is updated', async () => {
    const { site, browser } = await setup();
    const note = await create(browser);
    await publish(browser, note);
    const edited = await browser.json<Note>(`/api/notes/${note.id}`, { method: 'PUT', body: { ...note, body: 'more secrets' } });
    expect(edited.updatedAt).toBeGreaterThanOrEqual(edited.blog!.noteUpdatedAt);
    expect(String(site.files.get(`${FOLDER}my-post.md`))).toContain('public words');

    await env.DB.prepare("UPDATE notes SET blog = json_set(blog, '$.publishedOn', '2026-01-02')").run();
    expect((await publish(browser, edited, { body: 'version two' })).status).toBe(200);
    const file = String(site.files.get(`${FOLDER}my-post.md`));
    expect(file).toContain('pubDate: "2026-01-02"\nupdatedDate: "');
    expect(file).toContain('version two');
  });

  it.each([
    ['no description', { description: ' ' }],
    ['a long title', { title: 'x'.repeat(101) }],
    ['a path as address', { slug: '../../../.github/workflows/x' }],
    ['capitals in the address', { slug: 'My-Post' }],
    ['a page number as address', { slug: '2' }],
    ['the tag folder as address', { slug: 'tags' }],
    ['a tag without Latin letters', { tags: ['नेपाली'] }],
    ['an empty body', { body: '\n' }],
    ['an address used by another post', { slug: 'guide' }],
    ['an image that does not exist', { body: `![](./images/${'a'.repeat(40)}.png)` }],
  ])('refuses %s, without touching the site', async (_name, overrides) => {
    const { site, browser } = await setup();
    const note = await create(browser);
    expect((await publish(browser, note, overrides)).status).toBe(502);
    expect(site.commits).toBe(1);
    expect((await get(browser, note)).blog).toBeNull();
  });

  it('refuses to move a published post, and to publish from the trash', async () => {
    const { browser } = await setup();
    const note = await create(browser);
    await publish(browser, note);
    expect((await publish(browser, note, { slug: 'other' })).status).toBe(502);
    await browser.request(`/api/notes/${note.id}`, { method: 'DELETE' });
    expect((await publish(browser, note)).status).toBe(404);
  });

  it('publishes images with the post and removes those no post shows', async () => {
    const { site, browser } = await setup();
    const [shared, own] = [await uploadImage(browser, 1), await uploadImage(browser, 2)];
    const image = (name: string) => `![](./images/${name})`;
    const [first, second] = [await create(browser), await create(browser)];
    await publish(browser, first, { body: image(shared) + image(own) });
    await publish(browser, second, { slug: 'second', body: image(shared) });
    expect(site.files.has(`${FOLDER}images/${shared}`) && site.files.has(`${FOLDER}images/${own}`)).toBe(true);

    await browser.request('/api/blog/my-post', { method: 'DELETE' });
    expect(site.files.has(`${FOLDER}my-post.md`)).toBe(false);
    expect(site.files.has(`${FOLDER}images/${own}`)).toBe(false);
    expect(site.files.has(`${FOLDER}images/${shared}`)).toBe(true);
    expect((await get(browser, first)).blog).toBeNull();
    expect((await get(browser, second)).blog!.slug).toBe('second');
    expect(site.files.get('src/site.config.ts')).toBe('config');
  });

  it('lists every post on the site and links those that came from notes', async () => {
    const { browser } = await setup();
    const note = await create(browser);
    await publish(browser, note);
    const posts = await browser.json<BlogFile[]>('/api/blog');
    expect(posts.map(({ slug, noteId, isMdx }) => ({ slug, noteId, isMdx }))).toEqual([
      { slug: 'guide', noteId: null, isMdx: true },
      { slug: 'my-post', noteId: note.id, isMdx: false },
    ]);
    expect((await browser.json('/api/notes'))[0].isPublic).toBe(true);
  });

  it('remembers what is public in the private backup', async () => {
    const site = new FakeGitHub('owner/site', 'blog-token');
    const backup = new FakeGitHub();
    const browser = await signedInBrowser((input, init) => {
      const isSite = String(input).includes('/owner/site') || String(init?.body).includes('"name":"site"');
      return (isSite ? site : backup).fetcher(input, init);
    });
    const [note, plain] = [await create(browser), await create(browser)];
    await publish(browser, note);
    const { blog } = await get(browser, note);
    const saving = await browser.json('/api/sync/save');
    await browser.request(`/api/sync/save?commit=${saving.commit}`, { method: 'POST' });
    expect(String(backup.files.get(`notes/${plain.id}.md`))).not.toContain('blog:');

    await env.DB.batch([env.DB.prepare('DELETE FROM notes'), env.DB.prepare('DELETE FROM sync_state')]);
    const { commit } = await browser.json('/api/sync/load');
    await browser.request(`/api/sync/load?commit=${commit}`, { method: 'POST' });
    expect((await get(browser, note)).blog).toEqual(blog);
    expect((await get(browser, plain)).blog).toBeNull();
  });
});
