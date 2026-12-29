import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import { unified } from 'unified';
import { imageId } from '../src/image-rules.ts';
import { IMAGE_PATH } from './richText.ts';

type MdNode = {
  type: string;
  url?: string;
  identifier?: string;
  children?: MdNode[];
  position?: { start: { offset?: number }; end: { offset?: number } };
};

/**
 * Turns a note into the text of a blog post that looks the same on the public site.
 * The site renders HTML tags, while notes show them as text, so tags are escaped. That also keeps `List<String>` readable.
 */
export function toPublicBody(markdown: string): { body: string; problem: string | null } {
  const edits: { start: number; end: number; text: string }[] = [];
  let problem: string | null = null;

  const tree = unified().use(remarkParse).use(remarkGfm).parse(markdown) as MdNode;
  // Pictures can also be written as ![text][1], with the address on a separate line.
  const references = new Set<string>();
  const collect = (node: MdNode) => {
    if (node.type === 'imageReference') references.add(node.identifier!);
    node.children?.forEach(collect);
  };
  collect(tree);

  const visit = (node: MdNode) => {
    const start = node.position?.start.offset ?? 0;
    const end = node.position?.end.offset ?? 0;
    const source = markdown.slice(start, end);
    if (node.type === 'html') edits.push({ start, end, text: source.replaceAll('<', '&lt;') });
    if (node.type === 'image' || (node.type === 'definition' && references.has(node.identifier!))) {
      if (node.url!.startsWith(IMAGE_PATH) && imageId(node.url!.slice(IMAGE_PATH.length))) {
        edits.push({ start, end, text: source.replace(IMAGE_PATH, './images/') });
      } else if (!/^https?:\/\//.test(node.url!)) {
        // The site cannot be built with a picture it cannot find.
        problem ??= `This note has a picture that cannot be published: ${node.url || '(no address)'}`;
      }
    }
    node.children?.forEach(visit);
  };
  visit(tree);

  let body = markdown;
  for (const { start, end, text } of edits.sort((a, b) => b.start - a.start)) body = body.slice(0, start) + text + body.slice(end);
  return { body: body.trim(), problem };
}
