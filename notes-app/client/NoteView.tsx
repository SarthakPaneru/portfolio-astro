import Markdown, { defaultUrlTransform } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { IMAGE_PATH } from './richText.ts';

/** Renders Markdown for reading. Raw HTML is shown as text, never rendered. */
export default function NoteView({ title, body }: { title: string; body: string }) {
  return (
    <div className="prose">
      <h1>{title}</h1>
      <Markdown
        remarkPlugins={[remarkGfm]}
        // Blog posts keep their images in a folder beside them; the app serves the same files from its own.
        urlTransform={(url) => defaultUrlTransform(url.replace(/^\.\/images\//, IMAGE_PATH))}
        components={{ a: ({ node, ...props }) => <a {...props} target="_blank" rel="noopener noreferrer" /> }}
      >
        {body}
      </Markdown>
    </div>
  );
}
