import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SESSION_IDLE_MS, SESSION_MAX_MS } from '../../src/auth.ts';
import { runCleanup } from '../../src/cleanup.ts';
import { Browser, fakeGoogle, ORIGIN, OWNER, resetDatabase, signedInBrowser } from './helpers.ts';

beforeEach(resetDatabase);
afterEach(() => vi.useRealTimers());

const count = (table: string) => env.DB.prepare(`SELECT count(*) AS n FROM ${table}`).first<number>('n');

describe('sign-in', () => {
  it('asks Google for identity only, with state, nonce and PKCE', async () => {
    const response = await new Browser().request('/auth/login');
    const url = new URL(response.headers.get('location')!);
    expect(url.origin + url.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(url.searchParams.get('scope')).toBe('openid email');
    expect(url.searchParams.get('redirect_uri')).toBe(`${ORIGIN}/auth/callback`);
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    for (const name of ['state', 'nonce', 'code_challenge']) {
      expect(url.searchParams.get(name)!.length).toBeGreaterThanOrEqual(43);
    }
  });

  it('lets the owner in with a hardened cookie and stores only its hash', async () => {
    const google = await fakeGoogle(OWNER);
    const browser = new Browser({ fetcher: google.fetcher });
    const response = await google.signIn(browser);
    expect(response.headers.get('location')).toBe('/');

    const cookie = browser.setCookies.find((c) => c.startsWith('__Host-session='))!;
    for (const attribute of ['HttpOnly', 'Secure', 'SameSite=Lax', 'Path=/']) expect(cookie).toContain(attribute);
    expect(cookie).not.toContain('Domain');
    const stored = await env.DB.prepare('SELECT token_hash FROM sessions').first<string>('token_hash');
    expect(stored).not.toBe(browser.cookies.get('__Host-session'));
    expect(await browser.json('/api/session')).toMatchObject({ email: OWNER.email });
  });

  it.each([
    ['another account', { sub: 'x', email: 'someone@example.com', email_verified: true }],
    ['the owner address, unverified', { ...OWNER, email_verified: false }],
    ['the owner address, verified flag as text', { ...OWNER, email_verified: 'true' }],
    ['no email', { sub: 'x' }],
  ])('rejects %s', async (_name, account) => {
    const google = await fakeGoogle(account);
    const browser = new Browser({ fetcher: google.fetcher });
    expect((await google.signIn(browser)).headers.get('location')).toBe('/login?error=not_allowed');
    expect(await count('sessions')).toBe(0);
    expect(await count('owner')).toBe(0);
  });

  it('after the first sign-in, trusts the account id and not the email', async () => {
    await signedInBrowser();

    const impostor = await fakeGoogle({ ...OWNER, sub: 'different-account' });
    const denied = await impostor.signIn(new Browser({ fetcher: impostor.fetcher }));
    expect(denied.headers.get('location')).toBe('/login?error=not_allowed');

    const renamed = await fakeGoogle({ ...OWNER, email: 'new-address@example.com' });
    const allowed = await renamed.signIn(new Browser({ fetcher: renamed.fetcher }));
    expect(allowed.headers.get('location')).toBe('/');
  });

  it.each([
    ['a wrong nonce', { claims: { nonce: 'replayed' } }],
    ['a wrong audience', { claims: { aud: 'other-client' } }],
    ['a wrong issuer', { claims: { iss: 'https://evil.example' } }],
    ['an expired token', { claims: { exp: 1 } }],
    ['a bad signature', { signWith: 'other-key' as const }],
  ])('rejects an ID token with %s', async (_name, tamper) => {
    const google = await fakeGoogle(OWNER, tamper);
    const browser = new Browser({ fetcher: google.fetcher });
    expect((await google.signIn(browser)).headers.get('location')).toBe('/login?error=failed');
    expect(await count('sessions')).toBe(0);
  });

  it('rejects a wrong state, a bad code, and a callback this browser did not start', async () => {
    const google = await fakeGoogle(OWNER);
    const browser = new Browser({ fetcher: google.fetcher });
    expect((await google.signIn(browser, { state: 'forged' })).headers.get('location')).toBe('/login?error=failed');
    expect((await google.signIn(browser, { code: 'bad' })).headers.get('location')).toBe('/login?error=failed');
    expect((await browser.request('/auth/callback?state=a&code=b')).headers.get('location')).toBe('/login?error=expired');
    expect(await count('sessions')).toBe(0);
  });

  it('does not reflect unknown error codes on the sign-in page', async () => {
    const html = await (await new Browser().request('/login?error=<script>alert(1)</script>')).text();
    expect(html).not.toContain('alert(1)');
  });

  it('limits repeated sign-in attempts', async () => {
    const browser = new Browser();
    const locations = [];
    for (let i = 0; i < 12; i++) locations.push((await browser.request('/auth/login')).headers.get('location'));
    expect(locations.at(-1)).toBe('/login?error=rate_limited');
  });
});

describe('sessions', () => {
  it('expire when idle, and after the maximum age even when used', async () => {
    const idle = await signedInBrowser();
    const busy = await signedInBrowser();
    const start = Date.now();
    vi.useFakeTimers({ toFake: ['Date'] });

    vi.setSystemTime(start + SESSION_IDLE_MS - 60_000);
    expect((await busy.request('/api/session')).status).toBe(200);
    vi.setSystemTime(start + SESSION_IDLE_MS + 60_000);
    expect((await idle.request('/api/session')).status).toBe(401);
    expect((await busy.request('/api/session')).status).toBe(200);

    for (let t = SESSION_IDLE_MS; t < SESSION_MAX_MS; t += SESSION_IDLE_MS / 2) {
      vi.setSystemTime(start + t);
      await busy.request('/api/session');
    }
    vi.setSystemTime(start + SESSION_MAX_MS + 60_000);
    expect((await busy.request('/api/session')).status).toBe(401);

    await runCleanup(env);
    expect(await count('sessions')).toBe(0);
  });

  it('end on logout, here or everywhere', async () => {
    const [first, second, third] = [await signedInBrowser(), await signedInBrowser(), await signedInBrowser()];
    const stolen = new Map(first.cookies);
    expect((await first.request('/api/logout', { method: 'POST' })).status).toBe(204);
    for (const [name, value] of stolen) first.cookies.set(name, value);
    expect((await first.request('/api/session')).status).toBe(401);
    expect((await second.request('/api/session')).status).toBe(200);

    await second.request('/api/logout?everywhere=true', { method: 'POST' });
    expect((await third.request('/api/session')).status).toBe(401);
  });

  it('end when the owner row is removed', async () => {
    const browser = await signedInBrowser();
    await env.DB.prepare('DELETE FROM owner').run();
    expect((await browser.request('/api/session')).status).toBe(401);
  });
});
