import { getCollection, type CollectionEntry } from 'astro:content';

export type Post = CollectionEntry<'blog'>;

const showDrafts = import.meta.env.DEV || process.env.SHOW_DRAFTS === 'true';

/** Published posts (plus drafts in dev), newest first. */
export async function getPosts(): Promise<Post[]> {
  const posts = await getCollection('blog', ({ data }) => showDrafts || !data.draft);
  return posts.sort((a, b) => b.data.pubDate.valueOf() - a.data.pubDate.valueOf());
}

export function getTags(posts: Post[]): { tag: string; count: number }[] {
  // Grouped by URL, because two tags with the same URL, or a tag without one, would break the build.
  const bySlug = new Map<string, { tag: string; count: number }>();
  for (const post of posts) {
    for (const slug of new Set(post.data.tags.map(tagSlug))) {
      if (!slug) continue;
      const entry = bySlug.get(slug) ?? { tag: post.data.tags.find((t) => tagSlug(t) === slug)!, count: 0 };
      bySlug.set(slug, { ...entry, count: entry.count + 1 });
    }
  }
  return [...bySlug.values()].sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
}

export function tagSlug(tag: string): string {
  return tag.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

export function readingTime(body = ''): string {
  const words = body
    .replace(/```[\s\S]*?```/g, ' ')
    .split(/\s+/)
    .filter(Boolean).length;
  return `${Math.max(1, Math.round(words / 220))} min read`;
}

export function formatDate(date: Date): string {
  return date.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' });
}
