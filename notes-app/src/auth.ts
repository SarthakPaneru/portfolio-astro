import type { Context } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import * as oauth from 'oauth4webapi';

export type Fetcher = typeof fetch;
export type Session = { tokenHash: string; subject: string; email: string; expiresAt: number };
export type LoginError = 'cancelled' | 'expired' | 'not_allowed' | 'failed' | 'rate_limited';
type Ctx = Context<{ Bindings: Env; Variables: { session: Session } }>;

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
export const SESSION_MAX_MS = 7 * 24 * HOUR;
export const SESSION_IDLE_MS = 24 * HOUR;

// The __Host- prefix makes browsers reject these cookies if any other subdomain tries to set them.
const SESSION_COOKIE = '__Host-session';
const LOGIN_COOKIE = '__Host-login';
// Lax, not Strict: the browser arrives from Google, and Strict cookies are not sent on that navigation.
const COOKIE = { httpOnly: true, secure: true, sameSite: 'Lax', path: '/' } as const;

const GOOGLE: oauth.AuthorizationServer = {
  issuer: 'https://accounts.google.com',
  authorization_endpoint: 'https://accounts.google.com/o/oauth2/v2/auth',
  token_endpoint: 'https://oauth2.googleapis.com/token',
  jwks_uri: 'https://www.googleapis.com/oauth2/v3/certs',
  id_token_signing_alg_values_supported: ['RS256'],
};

const redirectUri = (env: Env) => `${env.APP_ORIGIN}/auth/callback`;

export async function startLogin(c: Ctx): Promise<Response> {
  const state = oauth.generateRandomState();
  const nonce = oauth.generateRandomNonce();
  const verifier = oauth.generateRandomCodeVerifier();
  setCookie(c, LOGIN_COOKIE, [state, nonce, verifier].join('.'), { ...COOKIE, maxAge: 600 });

  const url = new URL(GOOGLE.authorization_endpoint!);
  url.search = new URLSearchParams({
    client_id: c.env.GOOGLE_CLIENT_ID,
    redirect_uri: redirectUri(c.env),
    response_type: 'code',
    scope: 'openid email',
    state,
    nonce,
    code_challenge: await oauth.calculatePKCECodeChallenge(verifier),
    code_challenge_method: 'S256',
    prompt: 'select_account',
  }).toString();
  return c.redirect(url.toString());
}

/** Handles Google's redirect. Returns an error code, or null once the session cookie is set. */
export async function finishLogin(c: Ctx, fetcher: Fetcher): Promise<LoginError | null> {
  const [state, nonce, verifier] = getCookie(c, LOGIN_COOKIE)?.split('.') ?? [];
  deleteCookie(c, LOGIN_COOKIE, COOKIE); // single use
  if (!state || !nonce || !verifier) return 'expired';

  let claims: oauth.IDToken;
  try {
    claims = await fetchIdToken(c, fetcher, state, nonce, verifier);
  } catch (err) {
    if (err instanceof oauth.AuthorizationResponseError && err.error === 'access_denied') return 'cancelled';
    // The name and code only: messages and causes can carry tokens or claims.
    console.warn('login failed', err instanceof Error ? err.name : 'unknown', (err as { code?: string }).code ?? '');
    return 'failed';
  }

  if (!(await isOwner(c.env, claims))) {
    console.warn('login denied: not the owner');
    return 'not_allowed';
  }
  await createSession(c, claims.sub, String(claims.email ?? ''));
  return null;
}

async function fetchIdToken(c: Ctx, fetcher: Fetcher, state: string, nonce: string, verifier: string) {
  const client: oauth.Client = { client_id: c.env.GOOGLE_CLIENT_ID };
  const options = { [oauth.customFetch]: fetcher, signal: () => AbortSignal.timeout(10_000) };

  const params = oauth.validateAuthResponse(GOOGLE, client, new URL(c.req.url), state);
  const response = await oauth.authorizationCodeGrantRequest(
    GOOGLE,
    client,
    oauth.ClientSecretPost(c.env.GOOGLE_CLIENT_SECRET),
    params,
    redirectUri(c.env),
    verifier,
    options,
  );
  // Checks issuer, audience, expiry and nonce; the next call checks the signature against Google's keys.
  const result = await oauth.processAuthorizationCodeResponse(GOOGLE, client, response, {
    expectedNonce: nonce,
    requireIdToken: true,
  });
  await oauth.validateApplicationLevelSignature(GOOGLE, response, options);
  return oauth.getValidatedIdTokenClaims(result)!;
}

/**
 * The first sign-in must match OWNER_EMAIL, with the address verified by Google. That pins the account's
 * permanent `sub`, and from then on only that `sub` is accepted.
 */
async function isOwner(env: Env, claims: oauth.IDToken): Promise<boolean> {
  const pinned = () => env.DB.prepare('SELECT subject FROM owner WHERE id = 1').first<string>('subject');

  const subject = await pinned();
  if (subject !== null) return subject === claims.sub;

  const allowed = env.OWNER_EMAIL.trim().toLowerCase();
  if (!allowed || claims.email_verified !== true) return false;
  if (typeof claims.email !== 'string' || claims.email.toLowerCase() !== allowed) return false;

  await env.DB.prepare('INSERT INTO owner (id, subject, created_at) VALUES (1, ?, ?) ON CONFLICT DO NOTHING')
    .bind(claims.sub, Date.now())
    .run();
  return (await pinned()) === claims.sub;
}

export async function createSession(c: Ctx, subject: string, email: string): Promise<void> {
  const token = oauth.generateRandomState(); // 256 random bits
  const now = Date.now();
  // Signing in is also when old sessions are cleared out.
  await c.env.DB.prepare('DELETE FROM sessions WHERE expires_at < ? OR last_seen_at < ?').bind(now, now - SESSION_IDLE_MS).run();
  await c.env.DB.prepare(
    'INSERT INTO sessions (token_hash, owner_subject, email, created_at, last_seen_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)',
  )
    .bind(await sha256(token), subject, email, now, now, now + SESSION_MAX_MS)
    .run();
  setCookie(c, SESSION_COOKIE, token, { ...COOKIE, maxAge: SESSION_MAX_MS / 1000 });
}

export async function readSession(c: Ctx): Promise<Session | null> {
  const token = getCookie(c, SESSION_COOKIE);
  if (!token) return null;

  const tokenHash = await sha256(token);
  const now = Date.now();
  // Joining on owner means clearing or changing the owner row ends every session at once.
  const row = await c.env.DB.prepare(
    `SELECT s.owner_subject AS subject, s.email, s.expires_at AS expiresAt, s.last_seen_at AS lastSeenAt
       FROM sessions s JOIN owner o ON o.subject = s.owner_subject
      WHERE s.token_hash = ? AND s.expires_at > ? AND s.last_seen_at > ?`,
  )
    .bind(tokenHash, now, now - SESSION_IDLE_MS)
    .first<{ subject: string; email: string; expiresAt: number; lastSeenAt: number }>();
  if (!row) return null;

  if (now - row.lastSeenAt > 5 * MINUTE) {
    await c.env.DB.prepare('UPDATE sessions SET last_seen_at = ? WHERE token_hash = ?').bind(now, tokenHash).run();
  }
  return { tokenHash, subject: row.subject, email: row.email, expiresAt: row.expiresAt };
}

export async function endSession(c: Ctx, everywhere: boolean): Promise<void> {
  const { tokenHash, subject } = c.get('session');
  const query = everywhere
    ? c.env.DB.prepare('DELETE FROM sessions WHERE owner_subject = ?').bind(subject)
    : c.env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(tokenHash);
  await query.run();
  deleteCookie(c, SESSION_COOKIE, COOKIE);
}

async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return new Uint8Array(digest).toHex();
}
