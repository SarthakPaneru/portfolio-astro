import type { BlogPost } from '../src/blog-post.ts';
import type { BlogFile, LoadPlan, Note, NoteContent, NoteSummary, SavePlan, SyncStatus, View } from '../src/types.ts';

export type { BlogFile, LoadPlan, Note, NoteContent, NoteSummary, SavePlan, SyncStatus, View };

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
  const isFile = body instanceof Blob;
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      headers: body === undefined || isFile ? undefined : { 'content-type': 'application/json' },
      body: body === undefined || isFile ? body : JSON.stringify(body),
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
  create: (id: string, content: NoteContent) => call<Note>('POST', '/notes', { id, ...content }),
  save: (id: string, version: number, content: NoteContent) => call<Note>('PUT', `/notes/${id}`, { version, ...content }),
  setFlags: (id: string, flags: { pinned?: boolean; archived?: boolean }) => call<Note>('PATCH', `/notes/${id}`, flags),
  trash: (id: string) => call<void>('DELETE', `/notes/${id}`),
  deleteForever: (id: string) => call<void>('DELETE', `/trash/${id}`),
  emptyTrash: () => call<void>('DELETE', '/trash'),
  restore: (id: string) => call<void>('POST', `/notes/${id}/restore`),
  uploadImage: (image: Blob) => call<{ name: string }>('POST', '/images', image),
  blogPosts: () => call<BlogFile[]>('GET', '/blog'),
  uploadBlogImage: (id: string) => call<void>('POST', `/blog/images/${id}`),
  publish: (id: string, post: BlogPost, noteUpdatedAt: number) =>
    call<Note>('PUT', `/notes/${id}/blog`, { ...post, noteUpdatedAt }),
  unpublish: (slug: string) => call<void>('DELETE', `/blog/${slug}`),
  syncStatus: () => call<SyncStatus>('GET', '/sync'),
  planSave: () => call<SavePlan>('GET', '/sync/save'),
  saveImage: (id: string) => call<void>('POST', `/sync/save/images/${id}`),
  loadImage: (id: string) => call<void>('POST', `/sync/load/images/${id}`),
  saveToGitHub: (commit: string) => call<void>('POST', `/sync/save?commit=${commit}`),
  planLoad: () => call<LoadPlan>('GET', '/sync/load'),
  loadFromGitHub: (commit: string) => call<void>('POST', `/sync/load?commit=${commit}`),
};
