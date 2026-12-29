import { describe, expect, it } from 'vitest';
import { isBlank, titleFor } from '../../client/plainText.ts';

describe('untitled notes', () => {
  it.each([
    ['nothing', '', '', true],
    ['only spaces', '  ', '\n &nbsp;\n', true],
    ['a title', 'x', '', false],
    ['text', '', 'x', false],
    ['an image', '', '![](../images/x.png)', false],
  ])('with %s are blank: %s', (_name, title, body, expected) => expect(isBlank({ title, body })).toBe(expected));

  it.each([
    ['the given title', 'Mine', '# Other', 'Mine'],
    ['a heading', '', '\n\n## Week 1 **log**\n\ntext', 'Week 1 log'],
    ['the first line with words', '', '![shot](../images/x.png)\n\n---\n\n- [ ] नेपाली नोट', 'नेपाली नोट'],
    ['a fallback for only an image', '', '![shot](../images/x.png)', 'Untitled note'],
  ])('use %s', (_name, title, body, expected) => expect(titleFor({ title, body })).toBe(expected));

  it('shorten long first lines at a word', () => {
    const title = titleFor({ title: '', body: 'word '.repeat(60) });
    expect(title.length).toBeLessThanOrEqual(81);
    expect(title).toMatch(/word…$/);
  });
});
