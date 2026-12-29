import { useMemo, useState } from 'react';
import { BLOG_URL, checkPost, imagesIn, MAX_DESCRIPTION, MAX_POST_TITLE, toSlug } from '../src/blog-post.ts';
import { imageId } from '../src/image-rules.ts';
import { api, type Note } from './api.ts';
import NoteView from './NoteView.tsx';
import { toPublicBody } from './publicBody.ts';

type Props = { note: Note; onChange: (note: Note) => void; onClose: () => void };

/** Everything on this form, and the preview under it, is exactly what becomes public. */
export default function Publish({ note, onChange, onClose }: Props) {
  const { blog } = note;
  const [title, setTitle] = useState(blog?.title ?? note.title.slice(0, MAX_POST_TITLE));
  const [slug, setSlug] = useState(blog?.slug ?? toSlug(note.title));
  const [description, setDescription] = useState(blog?.description ?? '');
  const [tags, setTags] = useState((blog?.tags ?? note.tags.map(toSlug).filter(Boolean)).join(', '));
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);

  const { body, problem } = useMemo(() => toPublicBody(note.body), [note.body]);
  const images = useMemo(() => imagesIn(body), [body]);
  const post = {
    slug,
    title: title.trim(),
    description: description.trim(),
    tags: [...new Set(tags.split(',').map((tag) => tag.trim()).filter(Boolean))],
    body,
  };

  const run = async (action: () => Promise<string>) => {
    setMessage(null);
    try {
      setMessage({ text: await action(), error: false });
    } catch (err) {
      setMessage({ text: (err as Error).message, error: true });
    }
    setBusy('');
  };

  const publish = () => {
    const invalid = problem ?? checkPost(post);
    if (invalid) return setMessage({ text: invalid, error: true });
    const question = blog
      ? `Replace the public post at ${BLOG_URL}${slug}/ with this version?`
      : `Make this note public at ${BLOG_URL}${slug}/?\n\nAnyone can read it. If you unpublish it later, its text stays in the public history on GitHub.`;
    if (!confirm(question)) return;
    void run(async () => {
      for (const [i, name] of images.entries()) {
        setBusy(`Image ${i + 1} of ${images.length}…`);
        await api.uploadBlogImage(imageId(name)!);
      }
      setBusy('Publishing…');
      onChange(await api.publish(note.id, post, note.updatedAt));
      return blog ? 'Updated. The site shows it in about a minute.' : 'Published. The page is live in about a minute.';
    });
  };

  const unpublish = () => {
    if (!confirm(`Remove ${BLOG_URL}${blog!.slug}/ from the site? The note stays here. The post’s text stays in the public history on GitHub.`)) return;
    void run(async () => {
      setBusy('Unpublishing…');
      await api.unpublish(blog!.slug);
      onChange({ ...note, blog: null });
      return 'Unpublished. The page disappears in about a minute.';
    });
  };

  return (
    <section className="publish" aria-label="Publish to blog">
      <label>
        Title
        <input value={title} maxLength={MAX_POST_TITLE} onChange={(e) => setTitle(e.target.value)} />
      </label>
      <label>
        Address: {BLOG_URL}
        <input value={slug} disabled={blog !== null} placeholder="for-example-this" onChange={(e) => setSlug(e.target.value)} />
      </label>
      <label>
        Description, shown in the post list, search results and link previews ({description.length}/{MAX_DESCRIPTION})
        <input value={description} maxLength={MAX_DESCRIPTION} onChange={(e) => setDescription(e.target.value)} />
      </label>
      <label>
        Tags, separated by commas
        <input value={tags} onChange={(e) => setTags(e.target.value)} />
      </label>

      {message && (
        <p className={message.error ? 'notice error' : 'notice'} role={message.error ? 'alert' : 'status'}>
          {message.text}{' '}
          {!message.error && blog && (
            <a href={`${BLOG_URL}${blog.slug}/`} target="_blank" rel="noopener">
              Open the post
            </a>
          )}
        </p>
      )}
      <div className="toolbar">
        <button className="primary" onClick={publish} disabled={busy !== ''}>
          {blog ? 'Update the public post' : 'Make this public'}
        </button>
        {blog && (
          <button className="danger" onClick={unpublish} disabled={busy !== ''}>
            Unpublish
          </button>
        )}
        <button onClick={onClose} disabled={busy !== ''}>
          Close
        </button>
        <span className="status" role="status">
          {busy}
        </span>
      </div>

      <h2>This is what everyone will see</h2>
      <div className="preview">
        <NoteView title={title} body={body} />
      </div>
    </section>
  );
}
