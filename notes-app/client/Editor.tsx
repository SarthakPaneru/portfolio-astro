import { useImperativeHandle, useState, type Ref } from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { Note } from './api.ts';
import { useAutosave, type SaveState } from './useAutosave.ts';

export type EditorHandle = { flush: () => Promise<boolean> };

type Props = {
  ref: Ref<EditorHandle>;
  note: Note;
  onSaved: (note: Note) => void;
  onClose: () => void;
  onFlags: (flags: { pinned?: boolean; archived?: boolean }) => void;
  onTrash: () => void;
  onRestore: () => void;
};

export default function Editor({ ref, note, onSaved, onClose, onFlags, onTrash, onRestore }: Props) {
  const { draft, state, edit, flush, resolveConflict } = useAutosave(note, onSaved);
  const [editing, setEditing] = useState(note.body === '');
  const trashed = note.deletedAt !== null;
  useImperativeHandle(ref, () => ({ flush }), [flush]);

  return (
    <article className="editor">
      <div className="toolbar">
        <button className="back" onClick={onClose}>
          ← Notes
        </button>
        {trashed ? (
          <button onClick={onRestore}>Restore</button>
        ) : (
          <>
            <button onClick={() => setEditing(!editing)}>
              {editing ? 'Preview' : 'Edit'}
            </button>
            <button onClick={() => onFlags({ pinned: !note.pinned })}>{note.pinned ? 'Unpin' : 'Pin'}</button>
            <button onClick={() => onFlags({ archived: note.archivedAt === null })}>
              {note.archivedAt === null ? 'Archive' : 'Unarchive'}
            </button>
            <button className="danger" onClick={onTrash}>
              Delete
            </button>
          </>
        )}
        <SaveStatus state={state} />
      </div>

      {trashed && <p className="notice">This note is in the trash. It is deleted for good 30 days after you removed it.</p>}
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
          <button onClick={() => resolveConflict('theirs')}>Use the other version</button>
          <details>
            <summary>Show the other version</summary>
            <pre>{state.current.body}</pre>
          </details>
        </div>
      )}

      {editing && !trashed ? (
        <>
          <input
            className="title"
            aria-label="Title"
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
          <textarea
            aria-label="Note, in Markdown"
            placeholder="Write in Markdown…"
            value={draft.body}
            onChange={(e) => edit({ body: e.target.value })}
          />
        </>
      ) : (
        <div className="prose">
          <h1>{draft.title}</h1>
          {/* Raw HTML in notes is shown as text, never rendered. */}
          <Markdown
            remarkPlugins={[remarkGfm]}
            components={{ a: ({ node, ...props }) => <a {...props} target="_blank" rel="noopener noreferrer" /> }}
          >
            {draft.body}
          </Markdown>
        </div>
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
