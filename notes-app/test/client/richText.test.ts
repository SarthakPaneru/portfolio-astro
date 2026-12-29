import { MarkdownManager } from '@tiptap/markdown';
import { describe, expect, it } from 'vitest';
import { canEditAsRichText, extensions, roundTrip } from '../../client/richText.ts';

describe('rich text editing', () => {
  it.each([
    ['headings and marks', '# A\n\n## B\n\n**b** *i* ~~s~~ `c` [l](https://x.y "t")'],
    ['nested lists', '- a\n  - b\n    - c\n- d\n\n3. x\n4. y\n   - z'],
    ['checklists', '- [ ] a\n- [x] b\n  - [ ] c'],
    ['code', '```bash\nls | grep "*"\n  indented # not a heading\n```'],
    ['quotes and dividers', '> a\n>\n> b\n\n---\n\nend'],
    ['line breaks', 'one\ntwo  \nthree'],
    ['Nepali and emoji', 'नेपाली **बोल्ड** 🎉'],
    ['images', '![alt](../images/x.png)'],
    ['images inside text', 'see ![one](../images/x.png) and ![](../images/y.png) here'],
    ['images in lists and tables', '- a ![x](../images/x.png)'],
  ])('leaves %s exactly as written', (_name, markdown) => {
    expect(roundTrip(markdown).trim()).toBe(markdown);
    expect(canEditAsRichText(markdown)).toBe(true);
  });

  it.each([
    ['tables', '| a | b |\n|---|:-:|\n| 1 \\| 2 | `x` |'],
    ['Java generics and symbols', 'List<String> x = a_b * c & d;'],
    ['shell paths', 'Run `ufw allow 22/tcp` & check $HOME/*.log'],
    ['bare links', 'https://example.com/a_b'],
    ['other list markers', '* a\n* b\n\n1) c'],
    ['an empty note', ''],
  ])('keeps the meaning of %s, and is stable after one save', (_name, markdown) => {
    expect(canEditAsRichText(markdown)).toBe(true);
    const saved = roundTrip(markdown);
    expect(roundTrip(saved)).toBe(saved);
  });

  it.each([
    ['HTML', 'a <kbd>Ctrl</kbd> b'],
    ['HTML blocks', '<details>\n\nhidden\n\n</details>'],
    ['comments', 'a\n\n<!-- todo -->'],
    ['footnotes', 'a[^1]\n\n[^1]: note'],
  ])('refuses %s, which it would lose', (_name, markdown) => {
    expect(canEditAsRichText(markdown)).toBe(false);
  });

  it.each(['# apt update', '- x', '+ x', '* x', '1. x', '1) x', '---', '- - -', '===', '> x', '```', '    x', '<b>x</b>', '[x](y)', 'a\n# b', 'a\n---', 'a\n1. b'])(
    'saves the typed text %j as text',
    (text) => {
      const manager = new MarkdownManager({ extensions });
      const saved = manager.serialize({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });
      const { content } = manager.parse(saved);
      expect(content).toHaveLength(1);
      expect(content![0]!.type).toBe('paragraph');
      expect(content![0]!.content!.map((node) => node.text).join('')).toBe(text.trim());
    },
  );
});
