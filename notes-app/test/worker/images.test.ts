import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { runCleanup } from '../../src/cleanup.ts';
import { MAX_IMAGE } from '../../src/image-rules.ts';
import type { LoadPlan, Note } from '../../src/types.ts';
import { FakeGitHub } from './fake-github.ts';
import { Browser, resetDatabase, signedInBrowser } from './helpers.ts';

beforeEach(resetDatabase);

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const png = (fill: number, size = 3000) => new Uint8Array(size).fill(fill).map((byte, i) => PNG[i] ?? byte);
const text = (value: string) => new TextEncoder().encode(value);

const post = (browser: Browser, body: Uint8Array) => browser.request('/api/images', { method: 'POST', body });
const upload = async (browser: Browser, body: Uint8Array): Promise<string> =>
  ((await (await post(browser, body)).json()) as { name: string }).name;
const show = (browser: Browser, ...names: string[]) =>
  browser.json<Note>('/api/notes', {
    method: 'POST',
    body: { title: 'With image', body: names.map((name) => `![](../images/${name})`).join('\n'), tags: [] },
  });
const count = () => env.DB.prepare('SELECT count(*) AS n FROM images').first<number>('n');

describe('images', () => {
  it('are stored once and served only to the owner', async () => {
    const browser = await signedInBrowser();
    const name = await upload(browser, png(1));
    expect(name).toMatch(/^[0-9a-f]{40}\.png$/);
    expect(await upload(browser, png(1))).toBe(name);
    expect(await count()).toBe(1);

    const response = await browser.request(`/images/${name}`);
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(png(1));
    expect(response.headers.get('content-type')).toBe('image/png');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(response.headers.get('cache-control')).toContain('no-store');

    expect((await new Browser().request(`/images/${name}`)).status).toBe(401);
    expect((await browser.request(`/images/${name}`, { headers: { 'sec-fetch-site': 'same-site' } })).status).toBe(403);
    await env.DB.prepare("UPDATE images SET owner_subject = 'someone-else'").run();
    expect((await browser.request(`/images/${name}`)).status).toBe(404);
  });

  it.each([
    ['SVG, which can hold scripts', text('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'), 415],
    ['HTML', text('<!doctype html><script>alert(1)</script>'), 415],
    ['an empty file', new Uint8Array(0), 415],
    ['a file over the limit', png(1, MAX_IMAGE + 1), 413],
  ])('refuse %s', async (_name, body, status) => {
    const browser = await signedInBrowser();
    expect((await post(browser, body)).status).toBe(status);
    expect(await count()).toBe(0);
  });

  it('accept the largest allowed file, and stop before the database is full', async () => {
    const browser = await signedInBrowser();
    const name = await upload(browser, png(1, MAX_IMAGE));
    expect((await (await browser.request(`/images/${name}`)).arrayBuffer()).byteLength).toBe(MAX_IMAGE);
    await env.DB.prepare('UPDATE images SET size = 299999999').run();
    expect((await post(browser, png(2))).status).toBe(507);
  });

  it('are deleted after 30 days without a note, counted from when they were last used', async () => {
    const browser = await signedInBrowser();
    const [used, unused] = [await upload(browser, png(1)), await upload(browser, png(2))];
    const note = await show(browser, used);
    const day = 24 * 60 * 60_000;
    const names = async () => (await env.DB.prepare('SELECT id FROM images').all<{ id: string }>()).results.map((r) => `${r.id}.png`);

    await runCleanup(env);
    await runCleanup(env, Date.now() + 29 * day);
    expect(await count()).toBe(2);
    await runCleanup(env, Date.now() + 31 * day);
    expect(await names()).toEqual([used]);

    await env.DB.prepare("UPDATE notes SET body = '' WHERE id = ?").bind(note.id).run();
    await runCleanup(env, Date.now() + 40 * day); // removed from the note just now
    await env.DB.prepare('UPDATE notes SET body = ? WHERE id = ?').bind(used, note.id).run(); // undone
    await runCleanup(env, Date.now() + 80 * day);
    expect(await names()).toEqual([used]);
    expect(unused).not.toBe(used);
  });
});

describe('images on GitHub', () => {
  const save = async (browser: Browser) => {
    for (const id of await browser.json<string[]>('/api/sync/save/images')) {
      expect((await browser.request(`/api/sync/save/images/${id}`, { method: 'POST' })).status).toBe(204);
    }
    return browser.request('/api/sync/save', { method: 'POST' });
  };
  const load = async (browser: Browser) => {
    const plan = await browser.json<LoadPlan>('/api/sync/load');
    for (const id of plan.images) await browser.request(`/api/sync/load/images/${id}`, { method: 'POST' });
    return browser.request(`/api/sync/load?commit=${plan.commit}`, { method: 'POST' });
  };
  const setup = async () => {
    const github = new FakeGitHub();
    return { github, browser: await signedInBrowser(github.fetcher) };
  };

  it('are saved once, beside the notes, and come back after losing the database', async () => {
    const { github, browser } = await setup();
    const names = [await upload(browser, png(1)), await upload(browser, png(2, MAX_IMAGE))];
    await show(browser, ...names);
    expect((await save(browser)).status).toBe(204);
    for (const name of names) expect(github.files.has(`images/${name}`)).toBe(true);
    expect(await browser.json('/api/sync/save/images')).toEqual([]);

    await env.DB.batch(['notes', 'images', 'sync_state'].map((table) => env.DB.prepare(`DELETE FROM ${table}`)));
    expect((await load(browser)).status).toBe(204);
    const restored = await browser.request(`/images/${names[1]}`);
    expect(new Uint8Array(await restored.arrayBuffer())).toEqual(png(2, MAX_IMAGE));
    const { commits } = github;
    await save(browser);
    expect(github.commits).toBe(commits);
  });

  it('leave GitHub with the last note that shows them, but not just because the app lost them', async () => {
    const { github, browser } = await setup();
    const [kept, dropped] = [await upload(browser, png(1)), await upload(browser, png(2))];
    await show(browser, kept);
    const deleted = await show(browser, kept, dropped);
    await save(browser);
    expect(github.files.has(`images/${dropped}`)).toBe(true);
    await browser.request(`/api/notes/${deleted.id}`, { method: 'DELETE' });
    expect(await browser.json('/api/sync/save/images')).toEqual([]);
    await env.DB.prepare('DELETE FROM images').run(); // as after an interrupted load
    expect((await save(browser)).status).toBe(204);
    expect(github.files.has(`images/${kept}`)).toBe(true);
    expect(github.files.has(`images/${dropped}`)).toBe(false);
  });

  it('are not sent to a public repo, and a save without its images fails cleanly', async () => {
    const { github, browser } = await setup();
    const name = await upload(browser, png(1));
    await show(browser, name);
    expect((await browser.request('/api/sync/save', { method: 'POST' })).status).toBe(502);
    expect(github.commits).toBe(1);
    github.isPrivate = false;
    expect((await browser.request(`/api/sync/save/images/${name.slice(0, 40)}`, { method: 'POST' })).status).toBe(502);
    expect(github.uploads.size).toBe(0);
  });

  it('refuse files on GitHub that are not images', async () => {
    const { github, browser } = await setup();
    const { gitBlobSha } = await import('../../src/github.ts');
    const id = await gitBlobSha('<script>');
    github.files.set(`images/${id}.png`, '<script>');
    expect((await browser.request(`/api/sync/load/images/${id}`, { method: 'POST' })).status).toBe(415);
    expect(await count()).toBe(0);
  });
});
