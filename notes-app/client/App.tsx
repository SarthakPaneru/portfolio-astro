import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError, type Note, type NoteSummary, type View } from './api.ts';
import Editor, { type EditorHandle } from './Editor.tsx';
import Sync from './Sync.tsx';

const VIEWS: { view: View; label: string; empty: string }[] = [
  { view: 'active', label: 'Notes', empty: 'No notes yet. Create your first one.' },
  { view: 'archived', label: 'Archive', empty: 'Nothing is archived.' },
  { view: 'trash', label: 'Trash', empty: 'The trash is empty.' },
];

/** A preview without Markdown symbols or image links, which may be cut off at the end. */
const plainText = (markdown: string) =>
  markdown.replace(/!\[[^\]]*(\](\([^)]*\)?)?)?/g, ' ').replace(/[#*_`>|\-\s]+/g, ' ').trim();

export default function App() {
  const [email, setEmail] = useState('');
  const [view, setView] = useState<View>('active');
  const [search, setSearch] = useState('');
  const [tag, setTag] = useState('');
  const [notes, setNotes] = useState<NoteSummary[] | null>(null);
  const [tags, setTags] = useState<{ name: string; count: number }[]>([]);
  const [note, setNote] = useState<Note | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const editor = useRef<EditorHandle>(null);
  const latestList = useRef(0);

  /** Runs an action and shows its error, if any, in the banner. */
  const attempt = useCallback(async (action: () => Promise<void>) => {
    try {
      await action();
      setError(null);
    } catch (err) {
      setError(err instanceof ApiError ? err : new ApiError(0, 'Something went wrong.'));
    }
  }, []);

  const refresh = useCallback(
    () =>
      attempt(async () => {
        const request = ++latestList.current;
        const [list, allTags] = await Promise.all([api.list(view, search, tag), api.tags()]);
        if (request !== latestList.current) return; // a newer search has started
        setNotes(list);
        setTags(allTags);
      }),
    [attempt, view, search, tag],
  );

  useEffect(() => {
    const timer = setTimeout(refresh, search ? 250 : 0);
    return () => clearTimeout(timer);
  }, [refresh, search]);

  const show = useCallback((next: Note | null) => {
    setNote(next);
    history.replaceState(null, '', next ? `#${next.id}` : '/');
  }, []);

  useEffect(() => {
    void attempt(async () => setEmail((await api.session()).email));
    const id = location.hash.slice(1);
    if (id) api.get(id).then(show, () => show(null));
  }, [attempt, show]);

  /** Saves the open note, if any. Resolves to false if its text could not be saved. */
  const flush = async () => !editor.current || editor.current.flush();

  /** Leaves the open note only once its text is saved. */
  const afterSaving = (action: () => Promise<void>) =>
    attempt(async () => {
      if (await flush()) await action();
    });

  const open = (id: string) => afterSaving(async () => show(await api.get(id)));
  const close = () => afterSaving(async () => show(null));
  const changeView = (next: View) =>
    afterSaving(async () => {
      show(null);
      setNotes(null);
      setTag('');
      setView(next);
    });

  const create = () =>
    afterSaving(async () => {
      show(await api.create({ title: 'Untitled note', body: '', tags: [] }));
      if (view === 'active' && !search && !tag) return refresh();
      setSearch('');
      setTag('');
      setView('active');
    });

  const setFlags = (id: string, flags: { pinned?: boolean; archived?: boolean }) =>
    afterSaving(async () => {
      const updated = await api.setFlags(id, flags);
      show(flags.archived === undefined ? updated : null);
      await refresh();
    });

  const trash = ({ id, title }: Note) => {
    if (!confirm(`Move “${title}” to the trash? It is deleted for good after 30 days.`)) return;
    void attempt(async () => {
      await api.trash(id);
      show(null);
      await refresh();
    });
  };

  const restore = (id: string) =>
    attempt(async () => {
      await api.restore(id);
      show(null);
      await refresh();
    });

  const signOut = (everywhere: boolean) =>
    afterSaving(async () => {
      await api.logout(everywhere);
      location.assign('/login');
    });

  // Keeps the title and flags current without resetting the editor, which owns the text.
  const onSaved = useCallback(
    (saved: Note) => {
      setNote((open) => (open?.id === saved.id ? saved : open));
      void refresh();
    },
    [refresh],
  );

  const empty = search || tag ? 'No notes match.' : VIEWS.find((v) => v.view === view)!.empty;

  return (
    <div className={note ? 'app has-note' : 'app'}>
      <header>
        <span className="mark" aria-hidden="true">
          sp
        </span>
        <strong>Private notes</strong>
        <details className="account">
          <summary>{email || 'Account'}</summary>
          <div className="menu">
            <button onClick={() => signOut(false)}>Sign out</button>
            <button onClick={() => signOut(true)}>Sign out on all devices</button>
            <a href="https://sarthakpaneru.com.np/">Go to public site</a>
          </div>
        </details>
      </header>

      {error && (
        <p className="notice error banner" role="alert">
          {error.message} {error.status === 401 && <a href="/login">Sign in</a>}{' '}
          <button onClick={refresh}>Try again</button>
        </p>
      )}

      <aside>
        <button className="primary" onClick={create}>
          New note
        </button>
        <input type="search" aria-label="Search notes" placeholder="Search" value={search} onChange={(e) => setSearch(e.target.value)} />
        <nav aria-label="Views">
          {VIEWS.map((v) => (
            <button key={v.view} aria-pressed={v.view === view} onClick={() => changeView(v.view)}>
              {v.label}
            </button>
          ))}
        </nav>
        {view === 'active' && tags.length > 0 && (
          <div className="tags" role="group" aria-label="Filter by tag">
            {tags.map((t) => (
              <button key={t.name} className="chip" aria-pressed={t.name === tag} onClick={() => setTag(t.name === tag ? '' : t.name)}>
                {t.name} {t.count}
              </button>
            ))}
          </div>
        )}
        <ul className="list">
          {notes?.map((n) => (
            <li key={n.id}>
              <button aria-current={n.id === note?.id} onClick={() => open(n.id)}>
                <strong>
                  {n.pinned && <span title="Pinned">★ </span>}
                  {n.title}
                </strong>
                <span className="excerpt">{plainText(n.excerpt) || 'No text'}</span>
                <time dateTime={new Date(n.updatedAt).toISOString()}>{new Date(n.updatedAt).toLocaleString()}</time>
              </button>
            </li>
          ))}
        </ul>
        {notes === null && !error && <p className="muted">Loading…</p>}
        {notes?.length === 0 && <p className="muted">{empty}</p>}
        <Sync notes={notes} flush={flush} onBeforeLoad={() => show(null)} onLoaded={refresh} />
      </aside>

      <main>
        {note ? (
          <Editor
            key={note.id}
            ref={editor}
            note={note}
            onSaved={onSaved}
            onClose={close}
            onFlags={(flags) => setFlags(note.id, flags)}
            onTrash={() => trash(note)}
            onRestore={() => restore(note.id)}
          />
        ) : (
          <p className="muted placeholder">Choose a note, or create one.</p>
        )}
      </main>
    </div>
  );
}
