const DAY = 24 * 60 * 60_000;

/**
 * Deletes notes in the trash for good: one of them, or all if `id` is null. Nothing else ever deletes a note, and there
 * is no scheduled job. Returns how many notes were deleted.
 */
export async function deleteForever(env: Env, owner: string, id: string | null): Promise<number> {
  const inTrash = 'n.owner_subject = ?1 AND n.deleted_at IS NOT NULL AND (?2 IS NULL OR n.id = ?2)';
  const [, notes] = await env.DB.batch([
    // Their images go too, unless another note shows them. So do older images left behind by edits; newer ones may belong
    // to a note that is being written right now.
    env.DB.prepare(
      `DELETE FROM images
        WHERE owner_subject = ?1
          AND NOT EXISTS (SELECT 1 FROM notes n WHERE instr(n.body, images.id) > 0 AND NOT (${inTrash}))
          AND (created_at < ?3 OR EXISTS (SELECT 1 FROM notes n WHERE instr(n.body, images.id) > 0 AND ${inTrash}))`,
    ).bind(owner, id, Date.now() - DAY),
    env.DB.prepare(`DELETE FROM notes AS n WHERE ${inTrash}`).bind(owner, id),
  ]);
  return notes!.meta.changes;
}
