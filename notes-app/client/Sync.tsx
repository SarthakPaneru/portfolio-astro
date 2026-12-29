import { useCallback, useEffect, useState } from 'react';
import { api, ApiError, type LoadPlan, type NoteSummary, type SavePlan, type SyncStatus } from './api.ts';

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

  const app = `this app (${location.host})`;
  const github = `GitHub (${status?.repo ?? 'backup repo'})`;

  const save = () =>
    run('save', async () => {
      const plan = await api.planSave();
      const nothingToDo = plan.added.length + plan.updated.length + plan.removed.length + plan.images.length === 0;
      if (!nothingToDo && !confirm(describeSave(plan, app, github))) return null;
      await eachImage(plan.images, api.saveImage);
      await api.saveToGitHub(plan.commit);
      return nothingToDo ? 'GitHub already has everything in this app.' : 'Copied from this app to GitHub.';
    });

  const load = () =>
    run('load', async () => {
      const plan = await api.planLoad();
      const nothingToDo = plan.added.length + plan.replaced.length + plan.images.length === 0;
      if (!nothingToDo && !confirm(describeLoad(plan, github, app))) return null;
      if (!(await flush())) throw new ApiError(0, 'The open note could not be saved, so nothing was loaded.');
      if (!nothingToDo) onBeforeLoad();
      await eachImage(plan.images, api.loadImage);
      await api.loadFromGitHub(plan.commit);
      await onLoaded();
      return nothingToDo ? 'This app already has everything on GitHub.' : 'Copied from GitHub to this app.';
    });

  return (
    <section className="sync" aria-label="GitHub sync">
      {status && (
        <p className="muted">
          {status.unsynced > 0 ? `${count(status.unsynced)} not saved to GitHub.` : 'Everything here is on GitHub.'}
          {status.lastSavedAt !== null && ` Last saved ${new Date(status.lastSavedAt).toLocaleString()}.`}
          <br />
          GitHub repo:{' '}
          <a href={`https://github.com/${status.repo}`} target="_blank" rel="noopener noreferrer">
            {status.repo}
          </a>
        </p>
      )}
      <button onClick={save} disabled={busy !== null}>
        <strong>{busy === 'save' ? 'Saving…' : 'Save to GitHub'}</strong>
        <span className="muted">This app → GitHub</span>
      </button>
      <button onClick={load} disabled={busy !== null}>
        <strong>{busy === 'load' ? 'Loading…' : 'Load from GitHub'}</strong>
        <span className="muted">GitHub → this app</span>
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

const list = (titles: string[]) =>
  titles.slice(0, 8).map((title) => `\n  • ${title}`).join('') + (titles.length > 8 ? `\n  • and ${titles.length - 8} more` : '');
const addsImages = (images: string[]) => images.length > 0 && `Adds ${images.length === 1 ? '1 image' : `${images.length} images`}.`;
const paragraphs = (parts: (string | false | 0)[]) => parts.filter(Boolean).join('\n\n');

const direction = (from: string, to: string) => `FROM:  ${from}\nTO:  ${to}`;

function describeSave({ added, updated, removed, images, changedElsewhere }: SavePlan, from: string, to: string): string {
  const deleted = removed.filter((note) => !note.onlyOnGitHub).map((note) => note.title);
  const unknown = removed.filter((note) => note.onlyOnGitHub).map((note) => note.title);
  return paragraphs([
    'Save to GitHub?',
    direction(from, to),
    added.length && `Adds ${count(added.length)}:${list(added)}`,
    updated.length && `Updates ${count(updated.length)}:${list(updated)}`,
    deleted.length && `Removes ${count(deleted.length)} you deleted here:${list(deleted)}`,
    addsImages(images),
    unknown.length &&
      `WARNING: removes ${count(unknown.length)} that ${unknown.length === 1 ? 'is' : 'are'} on GitHub but not in this app:${list(unknown)}`,
    changedElsewhere &&
      'GitHub also has changes that were not made by this app. Saving replaces them. To keep them, cancel and use “Load from GitHub” first.',
  ]);
}

function describeLoad({ added, replaced, images }: LoadPlan, from: string, to: string): string {
  const lost = replaced.filter((note) => note.unsynced).map((note) => note.title);
  const safe = replaced.filter((note) => !note.unsynced).map((note) => note.title);
  return paragraphs([
    'Load from GitHub?',
    direction(from, to),
    added.length && `Adds ${count(added.length)}:${list(added)}`,
    safe.length && `Updates ${count(safe.length)}:${list(safe)}`,
    lost.length && `WARNING: replaces ${count(lost.length)} with changes that are not on GitHub. Those changes will be lost:${list(lost)}`,
    addsImages(images),
    'Notes that are only in this app are kept.',
  ]);
}
