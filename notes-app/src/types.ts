// Shapes shared by the Worker and the browser app.

export type View = 'active' | 'archived' | 'trash';
export type NoteContent = { title: string; body: string; tags: string[] };
export type NoteSummary = {
  id: string;
  title: string;
  excerpt: string;
  tags: string[];
  pinned: boolean;
  updatedAt: number;
};
export type Note = NoteContent & {
  id: string;
  pinned: boolean;
  version: number;
  createdAt: number;
  updatedAt: number;
  archivedAt: number | null;
  deletedAt: number | null;
};

/** `unsynced` counts notes with changes that are not on GitHub yet. */
export type SyncStatus = { unsynced: number; lastSavedAt: number | null };
/** What "Load from GitHub" would do. `unsynced` marks a note whose changes in the app would be lost. */
export type LoadPlan = { commit: string; added: string[]; replaced: { title: string; unsynced: boolean }[]; images: string[] };
