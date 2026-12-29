import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError, type Note, type NoteSummary, type View } from './api.ts';
import BlogPost from './BlogPost.tsx';
import Editor, { type EditorHandle } from './Editor.tsx';
import { plainText } from './plainText.ts';
import { newestFirst, toPost, type Post } from './posts.ts';
import Sync from './Sync.tsx';

/** The blog lists what is public; the other views list notes. */
type Tab = View | 'blog';

const VIEWS: { view: Tab; label: string; empty: string }[] = [
  { view: 'active', label: 'Notes', empty: 'No notes yet. Create your first one.' },
  { view: 'archived', label: 'Archive', empty: 'Nothing is archived.' },
  { view: 'trash', label: 'Trash', empty: 'The trash is empty.' },
  { view: 'blog', label: 'Blog', empty: 'There are no posts on the site yet.' },
];

/** A note that exists only on this screen. It is stored, and gets version 1, once something is written in it. */
const newNote = (): Note => ({
  id: crypto.randomUUID(),
  title: '',
  body: '',
  tags: [],
  pinned: false,
  version: 0,
  createdAt: 0,
  updatedAt: 0,
  archivedAt: null,
  deletedAt: null,
  blog: null,
});

export default function App() {
  const [email, setEmail] = useState('');
  const [view, setView] = useState<Tab>('active');
  const [search, setSearch] = useState('');
  const [tag, setTag] = useState('');
  const [notes, setNotes] = useState<NoteSummary[] | null>(null);
  const [tags, setTags] = useState<{ name: string; count: number }[]>([]);
  const [note, setNote] = useState<Note | null>(null);
  const [posts, setPosts] = useState<Post[] | null>(null);
  const [post, setPost] = useState<Post | null>(null);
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
        if (view === 'blog') return;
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
    setPost(null);
    setNote(next);
    history.replaceState(null, '', next && next.version > 0 ? `#${next.id}` : '/');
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
  const loadPosts = () =>
    attempt(async () => {
      setPosts(null);
      setPosts((await api.blogPosts()).map(toPost).sort(newestFirst));
    });

  const changeView = (next: Tab) =>
    afterSaving(async () => {
      show(null);
      setNotes(null);
      setTag('');
      setView(next);
      if (next === 'blog') void loadPosts();
    });

  const create = () =>
    afterSaving(async () => {
      show(newNote());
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

  const trash = ({ id, title, blog, version }: Note) => {
    if (version === 0) return show(null); // never stored, so there is nothing to put in the trash
    const stillPublic = blog ? '\n\nIts blog post stays public. To remove that too, unpublish it first.' : '';
    if (!confirm(`Move “${title}” to the trash? You can restore it from there.${stillPublic}`)) return;
    void attempt(async () => {
      await api.trash(id);
      show(null);
      await refresh();
    });
  };

  const removeForever = (question: string, action: () => Promise<void>) => {
    const github = 'If it was saved to GitHub before, the next “Save to GitHub” removes it there too, except from the history.';
    if (!confirm(`${question}\n\nThis cannot be undone. ${github}`)) return;
    void attempt(async () => {
      await action();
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
      if (saved.version === 1) history.replaceState(null, '', `#${saved.id}`); // just stored, so a reload can find it
      void refresh();
    },
    [refresh],
  );

  const matches = (p: Post) => `${p.title}\n${p.description}\n${p.body}`.toLowerCase().includes(search.trim().toLowerCase());
  const shownPosts = posts?.filter(matches);
  const listed = view === 'blog' ? shownPosts : notes;
  const empty = search || tag ? 'No notes match.' : VIEWS.find((v) => v.view === view)!.empty;

  return (
    <div className={note || post ? 'app has-note' : 'app'}>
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
          <button onClick={view === 'blog' ? loadPosts : refresh}>Try again</button>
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
        {view === 'trash' && notes !== null && notes.length > 0 && !search && (
          <button
            className="danger"
            onClick={() =>
              removeForever(
                notes.length === 1 ? 'Delete the note in the trash forever?' : `Delete all ${notes.length} notes in the trash forever?`,
                api.emptyTrash,
              )
            }
          >
            Empty trash
          </button>
        )}
        <ul className="list">
          {view === 'blog' &&
            shownPosts?.map((p) => (
              <li key={p.slug}>
                <button
                  aria-current={p.slug === post?.slug}
                  onClick={() =>
                    afterSaving(async () => {
                      show(null);
                      setPost(p);
                    })
                  }
                >
                  <strong>{p.title}</strong>
                  <span className="excerpt">{p.description}</span>
                  <time dateTime={p.date}>{p.draft ? 'Draft' : p.date}</time>
                </button>
              </li>
            ))}
          {view !== 'blog' && notes?.map((n) => (
            <li key={n.id}>
              <button aria-current={n.id === note?.id} onClick={() => open(n.id)}>
                <strong>
                  {n.pinned && <span title="Pinned">★ </span>}
                  {n.isPublic && <span title="Public on the blog">🌐 </span>}
                  {n.title}
                </strong>
                <span className="excerpt">{plainText(n.excerpt) || 'No text'}</span>
                <time dateTime={new Date(n.updatedAt).toISOString()}>{new Date(n.updatedAt).toLocaleString()}</time>
              </button>
            </li>
          ))}
        </ul>
        {!listed && !error && <p className="muted">Loading…</p>}
        {listed?.length === 0 && <p className="muted">{empty}</p>}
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
            onDeleteForever={() => removeForever(`Delete “${note.title}” forever?`, () => api.deleteForever(note.id))}
          />
        ) : post ? (
          <BlogPost
            key={post.slug}
            post={post}
            onClose={() => setPost(null)}
            onOpenNote={open}
            onUnpublished={() => {
              setPost(null);
              void loadPosts();
            }}
          />
        ) : (
          <p className="muted placeholder">{view === 'blog' ? 'Choose a post to read.' : 'Choose a note, or create one.'}</p>
        )}
      </main>
    </div>
  );
}
