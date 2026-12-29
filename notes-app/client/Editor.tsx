import { useImperativeHandle, useState, type Ref } from 'react';
import { BLOG_URL } from '../src/blog-post.ts';
import type { Note } from './api.ts';
import NoteView from './NoteView.tsx';
import Publish from './Publish.tsx';
import RichText from './RichText.tsx';
import { canEditAsRichText } from './richText.ts';
import { useAutosave, type SaveState } from './useAutosave.ts';

export type EditorHandle = { flush: () => Promise<boolean> };

type Mode = 'read' | 'rich' | 'markdown' | 'publish';

type Props = {
  ref: Ref<EditorHandle>;
  note: Note;
  onSaved: (note: Note) => void;
  onClose: () => void;
  onFlags: (flags: { pinned?: boolean; archived?: boolean }) => void;
  onTrash: () => void;
  onRestore: () => void;
  onDeleteForever: () => void;
};

export default function Editor({ ref, note, onSaved, onClose, onFlags, onTrash, onRestore, onDeleteForever }: Props) {
  const { draft, state, edit, flush, resolveConflict } = useAutosave(note, onSaved);
  const trashed = note.deletedAt !== null;
  const isNew = note.version === 0; // not stored yet
  const [mode, setMode] = useState<Mode>(note.body === '' && !trashed ? 'rich' : 'read');
  const [onlyMarkdown, setOnlyMarkdown] = useState(false);

  /** Opens the rich editor, unless it would damage something in this note. */
  const editRichText = () => {
    const safe = canEditAsRichText(draft.body);
    setOnlyMarkdown(!safe);
    setMode(safe ? 'rich' : 'markdown');
  };
  useImperativeHandle(ref, () => ({ flush }), [flush]);

  return (
    <article className="editor">
      <div className="toolbar">
        <button className="back" onClick={onClose}>
          ← Notes
        </button>
        {trashed ? (
          <>
            <button onClick={onRestore}>Restore</button>
            <button className="danger" onClick={onDeleteForever}>
              Delete forever
            </button>
          </>
        ) : (
          <>
            {mode === 'read' || mode === 'publish' ? (
              <button onClick={editRichText}>Edit</button>
            ) : (
              <>
                <button onClick={() => setMode('read')}>Done</button>
                <button onClick={mode === 'rich' ? () => setMode('markdown') : editRichText}>
                  {mode === 'rich' ? 'Markdown' : 'Rich text'}
                </button>
              </>
            )}
            {!isNew && mode !== 'publish' && (
              <button onClick={async () => (await flush()) && setMode('publish')}>{note.blog ? 'Blog post' : 'Publish to blog'}</button>
            )}
            {!isNew && (
              <>
                <button onClick={() => onFlags({ pinned: !note.pinned })}>{note.pinned ? 'Unpin' : 'Pin'}</button>
                <button onClick={() => onFlags({ archived: note.archivedAt === null })}>
                  {note.archivedAt === null ? 'Archive' : 'Unarchive'}
                </button>
              </>
            )}
            <button className="danger" onClick={onTrash}>
              {isNew ? 'Discard' : 'Delete'}
            </button>
          </>
        )}
        {isNew && state.kind === 'saved' ? <span className="status">Not saved until you write something</span> : <SaveStatus state={state} />}
      </div>

      {trashed && <p className="notice">This note is in the trash. It stays here until you restore it or delete it forever.</p>}
      {state.kind === 'failed' && (
        <p className="notice error" role="alert">
          {state.message} Your text is still here, but not saved.{' '}
          {state.signedOut && (
            <a href="/login" target="_blank">
              Sign in in a new tab
            </a>
          )}{' '}
          <button onClick={flush}>Try again</button>
        </p>
      )}
      {state.kind === 'conflict' && (
        <div className="notice error" role="alert">
          <p>This note was changed somewhere else. Keeping one version replaces the other.</p>
          <button onClick={() => resolveConflict('mine')}>Keep what is on this screen</button>
          <button
            onClick={() => {
              setMode('read'); // the open editor still holds the discarded text
              resolveConflict('theirs');
            }}
          >
            Use the other version
          </button>
          <details>
            <summary>Show the other version</summary>
            <pre>{state.current.body}</pre>
          </details>
        </div>
      )}

      {note.blog && mode !== 'publish' && (
        <p className="notice">
          Public at{' '}
          <a href={`${BLOG_URL}${note.blog.slug}/`} target="_blank" rel="noopener">
            /blog/{note.blog.slug}/
          </a>
          .{note.updatedAt > note.blog.noteUpdatedAt && ' The note has changed since. Those changes are still private.'}
        </p>
      )}
      {mode === 'markdown' && onlyMarkdown && (
        <p className="notice" role="status">
          This note uses something the rich text editor would change, such as HTML or footnotes, so it opens as Markdown.
        </p>
      )}

      {mode === 'publish' ? (
        <Publish note={note} onChange={onSaved} onClose={() => setMode('read')} />
      ) : mode !== 'read' ? (
        <>
          <input
            className="title"
            aria-label="Title"
            placeholder="Title"
            autoFocus={isNew}
            value={draft.title}
            maxLength={200}
            onChange={(e) => edit({ title: e.target.value })}
          />
          <input
            aria-label="Tags, separated by commas"
            placeholder="Tags, separated by commas"
            value={draft.tags}
            onChange={(e) => edit({ tags: e.target.value })}
          />
          {mode === 'rich' ? (
            <RichText value={draft.body} onChange={(body) => edit({ body })} />
          ) : (
            <textarea
              aria-label="Note, in Markdown"
              placeholder="Write in Markdown…"
              value={draft.body}
              onChange={(e) => edit({ body: e.target.value })}
            />
          )}
        </>
      ) : (
        <NoteView title={draft.title || note.title} body={draft.body} />
      )}
    </article>
  );
}

const LABELS: Record<SaveState['kind'], string> = {
  saved: 'Saved',
  unsaved: 'Unsaved changes',
  saving: 'Saving…',
  failed: 'Not saved',
  conflict: 'Not saved',
};

const SaveStatus = ({ state }: { state: SaveState }) => (
  <span className={`status ${state.kind}`} role="status">
    {LABELS[state.kind]}
  </span>
);
