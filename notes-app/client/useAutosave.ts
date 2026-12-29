import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError, type Note } from './api.ts';
import { isBlank, titleFor } from './plainText.ts';

export type Draft = { title: string; body: string; tags: string };
export type SaveState =
  | { kind: 'saved' | 'unsaved' | 'saving' }
  | { kind: 'failed'; message: string; signedOut: boolean }
  | { kind: 'conflict'; current: Note };

const DELAY = 1200;

export const toDraft = (note: Note): Draft => ({ title: note.title, body: note.body, tags: note.tags.join(', ') });
const isSame = (a: Draft, b: Draft) => a.title === b.title && a.body === b.body && a.tags === b.tags;

/** Saves shortly after typing stops, one request at a time. Unsaved text stays on screen until a save succeeds. */
export function useAutosave(note: Note, onSaved: (note: Note) => void) {
  const [draft, setDraft] = useState(() => toDraft(note));
  const [state, setState] = useState<SaveState>({ kind: 'saved' });

  const latest = useRef(draft);
  const saved = useRef(draft);
  const version = useRef(note.version);
  const running = useRef<Promise<boolean> | null>(null);
  const timer = useRef(0);

  const saveAll = useCallback(async (): Promise<boolean> => {
    while (!isSame(latest.current, saved.current)) {
      const sending = latest.current;
      const isNew = version.current === 0;
      if (isNew && isBlank(sending)) break; // a note exists only once something is written in it
      setState({ kind: 'saving' });
      try {
        const content = { title: titleFor(sending), body: sending.body, tags: sending.tags.split(',') };
        const result = await (isNew ? api.create(note.id, content) : api.save(note.id, version.current, content));
        version.current = result.version;
        saved.current = sending;
        onSaved(result);
      } catch (err) {
        const error = err instanceof ApiError ? err : new ApiError(0, 'Something went wrong.');
        if (error.current) setState({ kind: 'conflict', current: error.current });
        else setState({ kind: 'failed', message: error.message, signedOut: error.status === 401 });
        return false;
      }
    }
    setState({ kind: 'saved' });
    return true;
  }, [note.id, onSaved]);

  /** Saves now. Resolves to false if there is still unsaved text. */
  const flush = useCallback((): Promise<boolean> => {
    clearTimeout(timer.current);
    running.current ??= saveAll().finally(() => (running.current = null));
    return running.current;
  }, [saveAll]);

  const edit = (change: Partial<Draft>) => {
    latest.current = { ...latest.current, ...change };
    setDraft(latest.current);
    clearTimeout(timer.current);
    // A conflict waits for a decision, so typing must not trigger another attempt.
    if (state.kind === 'conflict') return;
    if (!running.current) setState({ kind: 'unsaved' });
    timer.current = window.setTimeout(flush, DELAY);
  };

  const resolveConflict = (keep: 'mine' | 'theirs') => {
    if (state.kind !== 'conflict') return;
    version.current = state.current.version;
    saved.current = toDraft(state.current);
    if (keep === 'theirs') {
      latest.current = saved.current;
      setDraft(latest.current);
    }
    void flush();
  };

  const hasUnsaved = state.kind !== 'saved';
  useEffect(() => {
    if (!hasUnsaved) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [hasUnsaved]);

  useEffect(() => {
    const retry = () => state.kind === 'failed' && void flush();
    window.addEventListener('online', retry);
    return () => window.removeEventListener('online', retry);
  }, [state.kind, flush]);

  useEffect(() => () => clearTimeout(timer.current), []);

  return { draft, state, edit, flush, resolveConflict };
}
