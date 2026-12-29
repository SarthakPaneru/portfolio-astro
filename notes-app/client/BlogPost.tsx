import { useState } from 'react';
import { BLOG_URL } from '../src/blog-post.ts';
import { api } from './api.ts';
import NoteView from './NoteView.tsx';
import type { Post } from './posts.ts';

type Props = { post: Post; onClose: () => void; onOpenNote: (id: string) => void; onUnpublished: () => void };

/** A post as it is on the public site, whether or not it was published from a note. */
export default function BlogPost({ post, onClose, onOpenNote, onUnpublished }: Props) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const unpublish = async () => {
    const lost = post.noteId ? '' : ' It has no note in this app, so save its text first if you want to keep it.';
    if (!confirm(`Remove “${post.title}” from the public site?${lost}`)) return;
    setBusy(true);
    try {
      await api.unpublish(post.slug);
      onUnpublished();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  return (
    <article className="editor">
      <div className="toolbar">
        <button className="back" onClick={onClose}>
          ← Blog
        </button>
        {post.noteId && <button onClick={() => onOpenNote(post.noteId!)}>Open its note</button>}
        {!post.draft && (
          <a className="button" href={`${BLOG_URL}${post.slug}/`} target="_blank" rel="noopener">
            Open on the site
          </a>
        )}
        {!post.isMdx && (
          <button className="danger" onClick={unpublish} disabled={busy}>
            Unpublish
          </button>
        )}
        <span className="status">{post.draft ? 'Draft, not on the site' : `Public since ${post.date}`}</span>
      </div>
      {error && (
        <p className="notice error" role="alert">
          {error}
        </p>
      )}
      {!post.noteId && <p className="notice">This post was not published from a note. Edit it in the site’s repository.</p>}
      <NoteView title={post.title} body={post.body} />
    </article>
  );
}
