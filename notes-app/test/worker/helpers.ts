import { applyD1Migrations, createExecutionContext, env, type D1Migration } from 'cloudflare:test';
import { createApp } from '../../src/app.ts';
import type { Fetcher } from '../../src/auth.ts';

export const ORIGIN = 'https://notes.test';
export const OWNER = { sub: 'owner-sub', email: 'owner@example.com', email_verified: true };

export async function resetDatabase() {
  await applyD1Migrations(env.DB, (env as Env & { TEST_MIGRATIONS: D1Migration[] }).TEST_MIGRATIONS);
  await env.DB.batch(
    ['owner', 'sessions', 'notes', 'images', 'sync_state'].map((table) => env.DB.prepare(`DELETE FROM ${table}`)),
  );
}

const noNetwork: Fetcher = async (input) => {
  throw new Error(`unexpected request to ${String(input)}`);
};

let nextIp = 0;

/** A browser stand-in: keeps cookies, and sends the headers a browser adds to same-origin requests. */
export class Browser {
  readonly cookies = new Map<string, string>();
  readonly setCookies: string[] = [];
  private readonly ip = `192.0.2.${++nextIp}`; // its own rate-limit bucket
  private readonly env: Env;
  private readonly app: ReturnType<typeof createApp>;

  constructor(options: { fetcher?: Fetcher; env?: Partial<Record<keyof Env, unknown>> } = {}) {
    this.app = createApp(options.fetcher ?? noNetwork);
    this.env = { ...env, ...options.env } as Env;
  }

  async request(path: string, init: { method?: string; body?: unknown; headers?: Record<string, string> } = {}) {
    const method = init.method ?? 'GET';
    const headers = new Headers({ 'cf-connecting-ip': this.ip, 'sec-fetch-site': 'same-origin' });
    if (method !== 'GET') headers.set('origin', ORIGIN);
    const isFile = init.body instanceof Uint8Array;
    if (init.body !== undefined && !isFile) headers.set('content-type', 'application/json');
    if (this.cookies.size) headers.set('cookie', [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; '));
    for (const [name, value] of Object.entries(init.headers ?? {})) headers.set(name, value);

    const body = isFile ? (init.body as Uint8Array<ArrayBuffer>) : init.body === undefined ? undefined : JSON.stringify(init.body);
    const request = new Request(ORIGIN + path, { method, headers, body, redirect: 'manual' });
    const response = await this.app.fetch(request, this.env, createExecutionContext());
    for (const cookie of response.headers.getSetCookie()) {
      this.setCookies.push(cookie);
      const [name, value] = cookie.split(';')[0]!.split('=') as [string, string];
      if (value && !/max-age=0/i.test(cookie)) this.cookies.set(name, value);
      else this.cookies.delete(name);
    }
    return response;
  }

  async json<T = any>(path: string, init?: Parameters<Browser['request']>[1]): Promise<T> {
    const response = await this.request(path, init);
    if (!response.ok) throw new Error(`${response.status} ${await response.text()}`);
    return response.json();
  }
}

type Tamper = { claims?: Record<string, unknown>; signWith?: 'other-key' };

const generateKeys = () =>
  crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true,
    ['sign', 'verify'],
  ) as Promise<CryptoKeyPair>;

// One key pair for all tests, because the app caches Google's public keys.
let googleKeys: Promise<CryptoKeyPair> | undefined;

/** Enough of Google to run the real flow: checks PKCE and the client secret, and signs real ID tokens. */
export async function fakeGoogle(account: Record<string, unknown>, tamper: Tamper = {}) {
  const keys = await (googleKeys ??= generateKeys());
  const signingKey = tamper.signWith ? (await generateKeys()).privateKey : keys.privateKey;
  const publicJwk = { ...(await crypto.subtle.exportKey('jwk', keys.publicKey)), kid: 'k1', use: 'sig', alg: 'RS256' };
  let login: URLSearchParams;

  const fetcher: Fetcher = async (input, init) => {
    const url = String(input);
    if (url === 'https://www.googleapis.com/oauth2/v3/certs') return Response.json({ keys: [publicJwk] });
    if (url !== 'https://oauth2.googleapis.com/token') throw new Error(`unexpected request to ${url}`);

    const form = new URLSearchParams(String(init!.body));
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(form.get('code_verifier')!));
    const ok =
      form.get('code') === 'good-code' &&
      form.get('client_secret') === 'client-secret' &&
      form.get('redirect_uri') === `${ORIGIN}/auth/callback` &&
      base64url(new Uint8Array(digest)) === login.get('code_challenge');
    if (!ok) return Response.json({ error: 'invalid_grant' }, { status: 400 });

    const now = Math.floor(Date.now() / 1000);
    const claims = {
      iss: 'https://accounts.google.com',
      aud: 'client-id',
      iat: now,
      exp: now + 3600,
      nonce: login.get('nonce'),
      ...account,
      ...tamper.claims,
    };
    const encode = (value: unknown) => base64url(new TextEncoder().encode(JSON.stringify(value)));
    const unsigned = `${encode({ alg: 'RS256', kid: 'k1' })}.${encode(claims)}`;
    const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', signingKey, new TextEncoder().encode(unsigned));
    return Response.json({
      access_token: 'access',
      token_type: 'Bearer',
      expires_in: 3600,
      id_token: `${unsigned}.${base64url(new Uint8Array(signature))}`,
    });
  };

  return {
    fetcher,
    /** Clicks "Sign in" and comes back from Google. `callback` overrides the returned parameters. */
    async signIn(browser: Browser, callback: Record<string, string> = {}) {
      const start = await browser.request('/auth/login');
      login = new URL(start.headers.get('location')!).searchParams;
      const params = new URLSearchParams({ state: login.get('state')!, code: 'good-code', ...callback });
      return browser.request(`/auth/callback?${params}`, { headers: { 'sec-fetch-site': 'cross-site' } });
    },
  };
}

export async function signedInBrowser(fetcher?: Fetcher, overrides?: Partial<Record<keyof Env, unknown>>) {
  const google = await fakeGoogle(OWNER);
  const browser = new Browser({
    env: overrides,
    fetcher: (input, init) => (String(input).startsWith('https://api.github.com/') && fetcher ? fetcher : google.fetcher)(input, init),
  });
  const response = await google.signIn(browser);
  if (response.headers.get('location') !== '/') throw new Error('test sign-in failed');
  return browser;
}

const base64url = (bytes: Uint8Array) => bytes.toBase64({ alphabet: 'base64url', omitPadding: true });
