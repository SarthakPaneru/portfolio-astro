import { SESSION_IDLE_MS } from './auth.ts';

const KEEP_MS = 30 * 24 * 60 * 60_000;

/** Purges what has been in the trash, or unused by any note, for 30 days, and sessions nobody can use any more. */
export async function runCleanup(env: Env, now = Date.now()): Promise<void> {
  const isUsed = 'EXISTS (SELECT 1 FROM notes WHERE instr(notes.body, images.id) > 0)';
  await env.DB.batch([
    env.DB.prepare('DELETE FROM notes WHERE deleted_at < ?').bind(now - KEEP_MS),
    env.DB.prepare(`UPDATE images SET unused_since = CASE WHEN ${isUsed} THEN NULL ELSE coalesce(unused_since, ?) END`).bind(now),
    env.DB.prepare('DELETE FROM images WHERE unused_since < ?').bind(now - KEEP_MS),
    env.DB.prepare('DELETE FROM sessions WHERE expires_at < ? OR last_seen_at < ?').bind(now, now - SESSION_IDLE_MS),
  ]);
}
