import { SESSION_IDLE_MS } from './auth.ts';

export const TRASH_DAYS = 30;

/** Purges notes that have been in the trash for 30 days, and sessions nobody can use any more. */
export async function runCleanup(env: Env, now = Date.now()): Promise<void> {
  await env.DB.batch([
    env.DB.prepare('DELETE FROM notes WHERE deleted_at < ?').bind(now - TRASH_DAYS * 24 * 60 * 60_000),
    env.DB.prepare('DELETE FROM sessions WHERE expires_at < ? OR last_seen_at < ?').bind(now, now - SESSION_IDLE_MS),
  ]);
}
