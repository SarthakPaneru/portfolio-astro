import { describe, expect, it } from 'vitest';
import { toPost } from '../../client/posts.ts';
import { toPublicBody } from '../../client/publicBody.ts';
import { toSlug } from '../../src/blog-post.ts';

const name = `${'a'.repeat(40)}.webp`;

describe('public text of a note', () => {
  it.each([
    ['generics', 'x List<String> y', 'x List&lt;String> y'],
    ['scripts', 'a\n\n<script>alert(1)</script>\n\nb', 'a\n\n&lt;script>alert(1)&lt;/script>\n\nb'],
    ['comments, so nothing is hidden from the preview', 'a <!-- secret --> b', 'a &lt;!-- secret --> b'],
    ['nothing inside code', '`List<String>`\n\n```java\nList<String> x;\n```', '`List<String>`\n\n```java\nList<String> x;\n```'],
    ['image links', `![a](../images/${name}) <b> ![b](../images/${name})`, `![a](./images/${name}) &lt;b> ![b](./images/${name})`],
    ['image definitions', `![a][1]\n\n[1]: ../images/${name}`, `![a][1]\n\n[1]: ./images/${name}`],
    ['nothing in ordinary text', '# नेपाली 🎉\n\n| a |\n|---|\n| b |', '# नेपाली 🎉\n\n| a |\n|---|\n| b |'],
  ])('changes %s', (_name, markdown, expected) => {
    expect(toPublicBody(markdown)).toEqual({ body: expected, problem: null });
  });

  it.each(['![](./other.png)', '![](file.png)', '![](../images/unknown.png)', '![a][1]\n\n[1]: x.png'])(
    'reports %s, which would stop the site from building',
    (markdown) => expect(toPublicBody(markdown).problem).toContain('cannot be published'),
  );
});

it('suggests addresses', () => {
  expect(toSlug('Week 1 — Café & SSH!')).toBe('week-1-cafe-ssh');
  expect(toSlug('नेपाली')).toBe('');
});

it('reads posts with normal, missing and broken headers', () => {
  const file = { slug: 'x', noteId: null, isMdx: false };
  const text = '---\ntitle: How to: "a"\n---\nbody';
  expect(toPost({ ...file, text: '---\ntitle: Hi\npubDate: 2026-12-29\ndraft: true\n---\n\nbody' })).toMatchObject({
    title: 'Hi',
    date: '2026-12-29',
    draft: true,
    body: 'body',
  });
  expect(toPost({ ...file, text: 'body' })).toMatchObject({ title: 'x', body: 'body' });
  expect(toPost({ ...file, text })).toMatchObject({ title: 'x', body: 'body' });
});
