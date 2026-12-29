import { imageId } from './image-rules.ts';

// Rules shared by the publishing form and the server. They mirror the public site's src/content.config.ts: a post
// that breaks them would stop the whole site from building.

export const BLOG_URL = 'https://sarthakpaneru.com.np/blog/';
export const MAX_POST_TITLE = 100;
export const MAX_DESCRIPTION = 200;
const MAX_POST_BODY = 300_000;

/** Exactly what becomes public. `body` links to images as `./images/<name>`. */
export type BlogPost = { slug: string; title: string; description: string; tags: string[]; body: string };

/** Lower-case words joined by hyphens, as in the site's own tag addresses. Empty if there are no Latin letters. */
export const toSlug = (text: string) =>
  text
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 80)
    .replace(/^-|-$/g, '');

/** Returns the first problem, or null if the post can be published. */
export function checkPost(post: BlogPost): string | null {
  if (!post.title.trim() || post.title.length > MAX_POST_TITLE) return `The title needs 1 to ${MAX_POST_TITLE} characters.`;
  if (!post.description.trim() || post.description.length > MAX_DESCRIPTION) {
    return `The description needs 1 to ${MAX_DESCRIPTION} characters.`;
  }
  if (!post.slug || post.slug !== toSlug(post.slug)) {
    return 'The address can use only small English letters, digits and single hyphens.';
  }
  // The site uses /blog/2/ for its second page and /blog/tags/ for tags.
  if (/^\d+$/.test(post.slug) || post.slug === 'tags') return 'That address is reserved by the site. Choose another.';
  if (post.tags.length > 10 || post.tags.some((tag) => !tag || tag !== toSlug(tag))) {
    return 'Blog tags can use only small English letters, digits and hyphens, and there can be at most 10.';
  }
  if (!post.body.trim()) return 'The note is empty.';
  if (post.body.length > MAX_POST_BODY) return 'The note is too long to publish.';
  return null;
}

/** Names of the stored images a post shows. */
export const imagesIn = (body: string) => [
  ...new Set([...body.matchAll(/\.\/images\/([0-9a-f]{40}\.\w+)/g)].map((match) => match[1]!).filter(imageId)),
];
