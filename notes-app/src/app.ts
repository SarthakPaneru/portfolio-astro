import { Hono, type Context, type MiddlewareHandler } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { endSession, finishLogin, readSession, startLogin, type Fetcher, type LoginError, type Session } from './auth.ts';
import { listPosts, publish, unpublish, uploadBlogImage } from './blog.ts';
import type { BlogPost } from './blog-post.ts';
import { SyncError } from './github.ts';
import { imageId } from './image-rules.ts';
import { ImageError, readImage, storeImage } from './images.ts';
import { UUID } from './note-file.ts';
import { isView, NoteStore, parseContent } from './notes.ts';
import { appPage, loginPage } from './pages.ts';
import { downloadImage, loadFromGitHub, planLoad, planSave, saveToGitHub, syncStatus, uploadImage } from './sync.ts';
import { deleteForever } from './trash.ts';

type AppEnv = { Bindings: Env; Variables: { session: Session } };

const HEADERS = {
  'content-security-policy': [
    "default-src 'none'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self' data:",
    "connect-src 'self'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ].join('; '),
  'cross-origin-opener-policy': 'same-origin',
  'cross-origin-resource-policy': 'same-origin',
  'permissions-policy': 'camera=(), geolocation=(), microphone=()',
  'referrer-policy': 'same-origin',
  'strict-transport-security': 'max-age=31536000',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'x-robots-tag': 'noindex, nofollow',
};

const isWrite = (method: string) => method !== 'GET' && method !== 'HEAD';

/** `fetcher` is a parameter so tests can stand in for Google and GitHub. */
export function createApp(fetcher: Fetcher = (input, init) => fetch(input, init)) {
  const app = new Hono<AppEnv>();

  app.use(async (c, next) => {
    if (c.env.NOTES_ENABLED === 'true') await next();
    else c.res = c.text('Private notes are switched off.', 503);

    for (const [name, value] of Object.entries(HEADERS)) c.res.headers.set(name, value);
    // no-transform also stops Cloudflare from injecting scripts into the pages.
    if (!c.req.path.startsWith('/assets/')) c.res.headers.set('cache-control', 'private, no-store, no-transform');
  });

  app.onError((err, c) => {
    if (err instanceof SyncError) {
      console.warn('sync failed:', err.message);
      return c.json({ error: err.message }, err.repoChanged ? 409 : 502);
    }
    if (err instanceof ImageError) return c.json({ error: err.message }, err.status);
    // The name only: database errors can quote the values that caused them.
    console.error('unhandled error', c.req.method, c.req.path, err.name);
    return c.json({ error: 'Something went wrong.' }, 500);
  });
  app.notFound((c) => c.json({ error: 'Not found.' }, 404));

  // --- Pages and sign-in ---

  app.get('/assets/*', async (c) => {
    const asset = await c.env.ASSETS.fetch(c.req.raw);
    return new Response(asset.body, asset); // copied so the headers can be changed
  });

  app.get('/', async (c) => ((await readSession(c)) ? c.html(appPage()) : c.redirect('/login')));
  app.get('/login', async (c) => ((await readSession(c)) ? c.redirect('/') : c.html(loginPage(c.req.query('error')))));

  const loginError = (error: LoginError) => `/login?error=${error}`;
  const limitSignIn: MiddlewareHandler<AppEnv> = async (c, next) => {
    const { success } = await c.env.AUTH_LIMITER.limit({ key: clientIp(c.req.raw) });
    if (!success) return c.redirect(loginError('rate_limited'));
    await next();
  };
  app.get('/auth/login', limitSignIn, (c) => startLogin(c));
  app.get('/auth/callback', limitSignIn, async (c) => {
    const error = await finishLogin(c, fetcher);
    return c.redirect(error ? loginError(error) : '/');
  });

  // --- API and images: every route below needs a same-origin request and a valid owner session ---

  const requireOwner: MiddlewareHandler<AppEnv> = async (c, next) => {
    const { success } = await c.env.API_LIMITER.limit({ key: clientIp(c.req.raw) });
    if (!success) return c.json({ error: 'Too many requests. Wait a minute and try again.' }, 429);

    // SameSite cookies do not stop requests from other *.sarthakpaneru.com.np pages; this does.
    const site = c.req.header('sec-fetch-site');
    const sameOrigin = site === undefined || site === 'same-origin';
    if (!sameOrigin || (isWrite(c.req.method) && c.req.header('origin') !== c.env.APP_ORIGIN)) {
      return c.json({ error: 'Cross-site request blocked.' }, 403);
    }

    const session = await readSession(c);
    if (!session) return c.json({ error: 'Your session has expired. Sign in again.' }, 401);
    c.set('session', session);
    await next();
  };
  app.use('/api/*', requireOwner);
  app.use('/images/*', requireOwner);
  // 200,000 characters of Devanagari is about 600 KB; JSON escaping can add more.
  app.use('/api/*', bodyLimit({ maxSize: 1_500_000, onError: (c) => c.json({ error: 'That is too large to save.' }, 413) }));

  app.get('/api/session', (c) => {
    const { email, expiresAt } = c.get('session');
    return c.json({ email, expiresAt });
  });
  app.post('/api/logout', async (c) => {
    await endSession(c, c.req.query('everywhere') === 'true');
    return c.body(null, 204);
  });

  const store = (c: { env: Env; get: (key: 'session') => Session }) => new NoteStore(c.env.DB, c.get('session').subject);
  const missing = { error: 'Note not found.' };

  app.get('/api/tags', async (c) => c.json(await store(c).tags()));

  app.get('/api/notes', async (c) => {
    const view = c.req.query('view') ?? 'active';
    if (!isView(view)) return c.json({ error: 'Unknown view.' }, 400);
    const search = (c.req.query('q') ?? '').trim().slice(0, 200);
    return c.json(await store(c).list(view, search, c.req.query('tag') ?? ''));
  });

  type SaveResult = Awaited<ReturnType<NoteStore['update']>>;
  const savedNote = (c: Context<AppEnv>, result: SaveResult, status: 200 | 201) => {
    if (!result) return c.json(missing, 404);
    if (result.conflict) return c.json({ error: 'This note was changed somewhere else.', current: result.note }, 409);
    return c.json(result.note, status);
  };

  app.post('/api/notes', async (c) => {
    const input = await readJson(c.req.raw);
    const content = parseContent(input);
    if (typeof content === 'string') return c.json({ error: content }, 400);
    const { id } = input as { id?: unknown };
    if (typeof id !== 'string' || !UUID.test(id)) return c.json({ error: 'The note id is missing.' }, 400);
    return savedNote(c, await store(c).create(id, content), 201);
  });

  app.get('/api/notes/:id', async (c) => {
    const note = await store(c).get(c.req.param('id'));
    return note ? c.json(note) : c.json(missing, 404);
  });

  app.put('/api/notes/:id', async (c) => {
    const input = await readJson(c.req.raw);
    const content = parseContent(input);
    if (typeof content === 'string') return c.json({ error: content }, 400);
    const { version } = input as { version?: unknown };
    if (typeof version !== 'number') return c.json({ error: 'The note version is missing.' }, 400);

    return savedNote(c, await store(c).update(c.req.param('id'), version, content), 200);
  });

  app.patch('/api/notes/:id', async (c) => {
    const { pinned, archived } = ((await readJson(c.req.raw)) ?? {}) as { pinned?: unknown; archived?: unknown };
    if (!isOptionalBoolean(pinned) || !isOptionalBoolean(archived)) {
      return c.json({ error: 'pinned and archived must be true or false.' }, 400);
    }
    const note = await store(c).setFlags(c.req.param('id'), { pinned, archived });
    return note ? c.json(note) : c.json(missing, 404);
  });

  app.delete('/api/notes/:id', async (c) =>
    (await store(c).trash(c.req.param('id'))) ? c.body(null, 204) : c.json(missing, 404),
  );
  app.post('/api/notes/:id/restore', async (c) =>
    (await store(c).restore(c.req.param('id'))) ? c.body(null, 204) : c.json(missing, 404),
  );

  app.delete('/api/trash', async (c) => {
    await deleteForever(c.env, c.get('session').subject, null);
    return c.body(null, 204);
  });
  app.delete('/api/trash/:id', async (c) => {
    const deleted = await deleteForever(c.env, c.get('session').subject, c.req.param('id'));
    return deleted > 0 ? c.body(null, 204) : c.json(missing, 404);
  });

  app.post('/api/images', async (c) => {
    const bytes = new Uint8Array(await c.req.raw.arrayBuffer());
    return c.json({ name: await storeImage(c.env, c.get('session').subject, bytes) }, 201);
  });
  app.get('/images/:name', async (c) => {
    const id = imageId(c.req.param('name'));
    const image = id && (await readImage(c.env, c.get('session').subject, id));
    if (!image) return c.json({ error: 'Image not found.' }, 404);
    return c.body(Uint8Array.fromBase64(image.data), 200, { 'content-type': image.type });
  });

  app.get('/api/blog', async (c) => c.json(await listPosts(c.env, fetcher, c.get('session').subject)));
  app.post('/api/blog/images/:id', async (c) => {
    await uploadBlogImage(c.env, fetcher, c.get('session').subject, c.req.param('id'));
    return c.body(null, 204);
  });
  app.put('/api/notes/:id/blog', async (c) => {
    const note = await store(c).get(c.req.param('id'));
    if (!note || note.deletedAt !== null) return c.json(missing, 404);
    const input = parsePost(await readJson(c.req.raw));
    if (!input) return c.json({ error: 'The post is not complete.' }, 400);
    const { noteUpdatedAt, ...post } = input;
    return c.json(await publish(c.env, fetcher, c.get('session').subject, note, post, noteUpdatedAt));
  });
  app.delete('/api/blog/:slug{[a-z0-9-]+}', async (c) => {
    await unpublish(c.env, fetcher, c.get('session').subject, c.req.param('slug'));
    return c.body(null, 204);
  });

  app.get('/api/sync', async (c) => c.json(await syncStatus(c.env, c.get('session').subject)));
  app.get('/api/sync/save', async (c) => c.json(await planSave(c.env, fetcher, c.get('session').subject)));
  app.post('/api/sync/save/images/:id', async (c) => {
    await uploadImage(c.env, fetcher, c.get('session').subject, c.req.param('id'));
    return c.body(null, 204);
  });
  app.post('/api/sync/save', async (c) => {
    // The commit from the plan the owner approved.
    await saveToGitHub(c.env, fetcher, c.get('session').subject, c.req.query('commit') ?? '');
    return c.body(null, 204);
  });
  app.get('/api/sync/load', async (c) => c.json(await planLoad(c.env, fetcher, c.get('session').subject)));
  app.post('/api/sync/load/images/:id{[0-9a-f]{40}}', async (c) => {
    await downloadImage(c.env, fetcher, c.get('session').subject, c.req.param('id'));
    return c.body(null, 204);
  });
  app.post('/api/sync/load', async (c) => {
    // The commit from the plan the owner approved.
    await loadFromGitHub(c.env, fetcher, c.get('session').subject, c.req.query('commit') ?? '');
    return c.body(null, 204);
  });

  return app;
}

const clientIp = (request: Request) => request.headers.get('cf-connecting-ip') ?? 'unknown';
const isOptionalBoolean = (value: unknown) => value === undefined || typeof value === 'boolean';

/** Takes only the known fields, because all of them become public. */
function parsePost(input: unknown): (BlogPost & { noteUpdatedAt: number }) | null {
  const { slug, title, description, tags, body, noteUpdatedAt } = (input ?? {}) as Record<string, unknown>;
  const texts = [slug, title, description, body];
  if (!texts.every((text) => typeof text === 'string') || typeof noteUpdatedAt !== 'number') return null;
  if (!Array.isArray(tags) || !tags.every((tag) => typeof tag === 'string')) return null;
  return { slug, title, description, tags, body, noteUpdatedAt } as BlogPost & { noteUpdatedAt: number };
}

async function readJson(request: Request): Promise<unknown> {
  if (!request.headers.get('content-type')?.startsWith('application/json')) return null;
  return request.json().catch(() => null);
}
