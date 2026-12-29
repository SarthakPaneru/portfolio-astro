import { useCallback, useEffect, useState } from 'react';
import { api, ApiError, type LoadPlan, type NoteSummary, type SyncStatus } from './api.ts';

type Props = {
  /** The status is checked again whenever the list is reloaded. */
  notes: NoteSummary[] | null;
  flush: () => Promise<boolean>;
  onBeforeLoad: () => void;
  onLoaded: () => Promise<void>;
};

export default function Sync({ notes, flush, onBeforeLoad, onLoaded }: Props) {
  const [status, setStatus] = useState<SyncStatus | null>(null);
  const [busy, setBusy] = useState<'save' | 'load' | null>(null);
  const [progress, setProgress] = useState('');
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);

  const check = useCallback(() => api.syncStatus().then(setStatus, () => setStatus(null)), []);
  useEffect(() => void check(), [check, notes]);

  const run = async (kind: 'save' | 'load', action: () => Promise<string | null>) => {
    setBusy(kind);
    setMessage(null);
    try {
      if (!(await flush())) throw new ApiError(0, 'The open note could not be saved, so nothing was synced.');
      const done = await action();
      if (done) setMessage({ text: done, error: false });
    } catch (err) {
      setMessage({ text: err instanceof ApiError ? err.message : 'Something went wrong.', error: true });
    }
    await check();
    setProgress('');
    setBusy(null);
  };

  const eachImage = async (ids: string[], action: (id: string) => Promise<void>) => {
    for (const [i, id] of ids.entries()) {
      setProgress(`Image ${i + 1} of ${ids.length}…`);
      await action(id);
    }
    setProgress('');
  };

  const save = () =>
    run('save', async () => {
      await eachImage(await api.imagesToSave(), api.saveImage);
      try {
        await api.saveToGitHub(false);
      } catch (err) {
        if (!(err instanceof ApiError) || err.status !== 409) throw err;
        const question = `${err.message}\n\nReplace them with the notes in this app? To keep them, cancel and use “Load from GitHub” first.`;
        if (!confirm(question)) return null;
        await api.saveToGitHub(true);
      }
      return 'Saved to GitHub.';
    });

  const load = () =>
    run('load', async () => {
      const plan = await api.planLoad();
      const nothingToDo = plan.added.length + plan.replaced.length + plan.images.length === 0;
      if (!nothingToDo && !confirm(describe(plan))) return null;
      if (!(await flush())) throw new ApiError(0, 'The open note could not be saved, so nothing was loaded.');
      if (!nothingToDo) onBeforeLoad();
      await eachImage(plan.images, api.loadImage);
      await api.loadFromGitHub(plan.commit);
      await onLoaded();
      return nothingToDo ? 'Nothing new on GitHub.' : 'Loaded from GitHub.';
    });

  return (
    <section className="sync" aria-label="GitHub sync">
      {status && (
        <p className="muted">
          {status.unsynced > 0 ? `${count(status.unsynced)} not saved to GitHub.` : 'Everything here is on GitHub.'}
          {status.lastSavedAt !== null && ` Last saved ${new Date(status.lastSavedAt).toLocaleString()}.`}
        </p>
      )}
      <button onClick={save} disabled={busy !== null}>
        {busy === 'save' ? 'Saving…' : 'Save to GitHub'}
      </button>
      <button onClick={load} disabled={busy !== null}>
        {busy === 'load' ? 'Loading…' : 'Load from GitHub'}
      </button>
      {progress && (
        <p className="muted" role="status">
          {progress}
        </p>
      )}
      {message && (
        <p className={message.error ? 'notice error' : 'notice'} role={message.error ? 'alert' : 'status'}>
          {message.text}
        </p>
      )}
    </section>
  );
}

const count = (n: number) => (n === 1 ? '1 note' : `${n} notes`);

function describe({ added, replaced, images }: LoadPlan): string {
  const list = (titles: string[]) =>
    titles.slice(0, 8).map((title) => `\n  • ${title}`).join('') + (titles.length > 8 ? `\n  • and ${titles.length - 8} more` : '');
  const lost = replaced.filter((note) => note.unsynced).map((note) => note.title);
  const safe = replaced.filter((note) => !note.unsynced).map((note) => note.title);
  return [
    'Load from GitHub?',
    added.length && `Adds ${count(added.length)}:${list(added)}`,
    safe.length && `Updates ${count(safe.length)}:${list(safe)}`,
    lost.length && `WARNING: replaces ${count(lost.length)} with changes that are not on GitHub. Those changes will be lost:${list(lost)}`,
    images.length && `Adds ${images.length === 1 ? '1 image' : `${images.length} images`}.`,
    'Notes that are only in this app are kept.',
  ]
    .filter(Boolean)
    .join('\n\n');
}
