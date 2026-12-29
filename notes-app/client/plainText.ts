/** Text without Markdown symbols or image links, which may be cut off at the end. */
export const plainText = (markdown: string) =>
  markdown
    .replace(/!\[[^\]]*(\](\([^)]*\)?)?)?/g, ' ')
    .replace(/[#*_`>|\-\s]+/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .trim();

/** True for a note nobody has written anything in. An image counts as content. */
export const isBlank = ({ title, body }: { title: string; body: string }) =>
  !title.trim() && !body.replace(/&nbsp;|\s/g, '');

/** The title to save: the one given, or else the first line with words in it, so untitled text is never lost. */
export function titleFor({ title, body }: { title: string; body: string }): string {
  if (title.trim()) return title;
  const line = body
    .split('\n')
    .map((text) => plainText(text).replace(/^(\[[ x]\]|\d+[.)])\s*/i, '')) // checkbox or list number
    .find((text) => /[\p{L}\p{N}]/u.test(text));
  if (!line) return 'Untitled note';
  const start = [...line].slice(0, 80).join('');
  return start === line ? line : `${start.replace(/\s+\S*$/, '')}…`;
}
