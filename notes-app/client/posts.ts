import { parse } from 'yaml';
import type { BlogFile } from './api.ts';

export type Post = Omit<BlogFile, 'text'> & { title: string; description: string; date: string; draft: boolean; body: string };

/** Reads the header of a post. A post with a broken header is still listed, under its address. */
export function toPost({ text, ...file }: BlogFile): Post {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text);
  let front: Record<string, unknown> = {};
  try {
    front = parse(match?.[1] ?? '') ?? {};
  } catch {
    // Listed without details.
  }
  return {
    ...file,
    title: String(front.title ?? file.slug),
    description: String(front.description ?? ''),
    date: String(front.pubDate ?? '').slice(0, 10),
    draft: front.draft === true,
    body: (match?.[2] ?? text).trim(),
  };
}

export const newestFirst = (a: Post, b: Post) => b.date.localeCompare(a.date) || a.title.localeCompare(b.title);
