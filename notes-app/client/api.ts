import type { LoadPlan, Note, NoteContent, NoteSummary, SyncStatus, View } from '../src/types.ts';

export type { LoadPlan, Note, NoteContent, NoteSummary, SyncStatus, View };

export class ApiError extends Error {
  /** 0 when the server could not be reached. */
  readonly status: number;
  /** The stored note, when a save was refused because it changed elsewhere. */
  readonly current: Note | undefined;

  constructor(status: number, message: string, current?: Note) {
    super(message);
    this.status = status;
    this.current = current;
  }
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      headers: body === undefined ? undefined : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'Could not reach the server. Check your connection.');
  }
  if (response.status === 204) return undefined as T;
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new ApiError(response.status, data?.error ?? 'Something went wrong.', data?.current);
  return data as T;
}

export const api = {
  session: () => call<{ email: string; expiresAt: number }>('GET', '/session'),
  logout: (everywhere: boolean) => call<void>('POST', `/logout?everywhere=${everywhere}`),
  list: (view: View, search: string, tag: string) =>
    call<NoteSummary[]>('GET', `/notes?${new URLSearchParams({ view, q: search, tag })}`),
  tags: () => call<{ name: string; count: number }[]>('GET', '/tags'),
  get: (id: string) => call<Note>('GET', `/notes/${id}`),
  create: (content: NoteContent) => call<Note>('POST', '/notes', content),
  save: (id: string, version: number, content: NoteContent) => call<Note>('PUT', `/notes/${id}`, { version, ...content }),
  setFlags: (id: string, flags: { pinned?: boolean; archived?: boolean }) => call<Note>('PATCH', `/notes/${id}`, flags),
  trash: (id: string) => call<void>('DELETE', `/notes/${id}`),
  restore: (id: string) => call<void>('POST', `/notes/${id}/restore`),
  syncStatus: () => call<SyncStatus>('GET', '/sync'),
  saveToGitHub: (overwrite: boolean) => call<void>('POST', `/sync/save?overwrite=${overwrite}`),
  planLoad: () => call<LoadPlan>('GET', '/sync/load'),
  loadFromGitHub: (commit: string) => call<void>('POST', `/sync/load?commit=${commit}`),
};
