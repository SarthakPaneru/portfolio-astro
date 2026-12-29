import Image from '@tiptap/extension-image';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import { TableKit } from '@tiptap/extension-table';
import { Markdown, MarkdownManager } from '@tiptap/markdown';
import StarterKit from '@tiptap/starter-kit';
import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import { unified } from 'unified';

// Notes are stored as Markdown. The rich editor reads and writes that same Markdown, so both ways of editing,
// the reading view and the files on GitHub always show one text.

const Starter = StarterKit.configure({
  underline: false, // Markdown has no underline
  trailingNode: false,
  link: { openOnClick: false, defaultProtocol: 'https' },
}).extend({
  addExtensions() {
    return (this.parent?.() ?? []).map((extension) => {
      if (extension.name !== 'paragraph') return extension;
      const render = extension.config.renderMarkdown as (...args: unknown[]) => string;
      return extension.extend({ renderMarkdown: (...args: unknown[]) => escapeLineStarts(render(...args)) });
    });
  },
});

/** Notes link to images by this path. It works in the app, and on GitHub from a file in `notes/`. */
export const IMAGE_PATH = '../images/';

// Pictures pasted along with text from other sites are dropped: the app never loads images from elsewhere.
const NoteImage = Image.extend({
  parseHTML: () => [
    {
      tag: 'img[src]',
      getAttrs: (img) => {
        const { origin, pathname } = new URL(img.getAttribute('src')!, location.origin);
        if (origin !== location.origin || !pathname.startsWith('/images/')) return false;
        return { src: IMAGE_PATH + pathname.slice('/images/'.length), alt: img.getAttribute('alt') };
      },
    },
  ],
}).configure({ inline: true });

export const extensions = [Starter, TaskList, TaskItem.configure({ nested: true }), TableKit, NoteImage, Markdown];

/** Keeps text such as "# apt update" or "1. note" as text, where Markdown would see a heading or a list. */
const escapeLineStarts = (text: string) =>
  text
    .replace(/^[ \t]+/gm, '')
    .replace(/^(#{1,6}|[-+])(?=\s|$)/gm, '\\$1')
    .replace(/^(\d+)([.)])(?=\s|$)/gm, '$1\\$2')
    .replace(/^([-=])(?=[-=]*[ \t]*$)/gm, '\\$1');

let manager: MarkdownManager | undefined;

/** The Markdown the rich editor would save for this text. */
export function roundTrip(markdown: string): string {
  manager ??= new MarkdownManager({ extensions });
  return manager.serialize(manager.parse(markdown));
}

/** False if the rich editor would lose or change something, such as raw HTML or footnotes. */
export function canEditAsRichText(markdown: string): boolean {
  try {
    return outline(markdown) === outline(roundTrip(markdown));
  } catch {
    return false;
  }
}

type MdNode = { type: string; value?: string; children?: MdNode[]; [key: string]: unknown };

/** What the reading view would show, ignoring how it was typed (`*` or `-`, table padding, escapes). */
function outline(markdown: string): string {
  const simplify = ({ position, spread, data, children, ...node }: MdNode): MdNode => {
    if (!children) return node;
    const merged: MdNode[] = [];
    for (let child of children.map(simplify)) {
      // The reading view shows tags as text, so `List<String>` in a sentence is just text.
      if (child.type === 'html' && node.type !== 'root') child = { ...child, type: 'text' };
      const last = merged.at(-1);
      if (child.type === 'text' && last?.type === 'text') last.value! += child.value!;
      else merged.push(child);
    }
    return { ...node, children: merged };
  };
  return JSON.stringify(simplify(unified().use(remarkParse).use(remarkGfm).parse(markdown) as MdNode));
}
