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
  isPublic: boolean;
};
export type Note = NoteContent & {
  id: string;
  pinned: boolean;
  version: number;
  createdAt: number;
  updatedAt: number;
  archivedAt: number | null;
  deletedAt: number | null;
  blog: NoteBlog | null;
};

/** The public copy of a note. The post is out of date when the note's `updatedAt` is later than `noteUpdatedAt`. */
export type NoteBlog = {
  slug: string;
  title: string;
  description: string;
  tags: string[];
  publishedOn: string;
  noteUpdatedAt: number;
};
/** A post as stored in the site's repo. `noteId` is the note it was published from, if any. */
export type BlogFile = { slug: string; text: string; noteId: string | null; isMdx: boolean };

/** `unsynced` counts notes with changes that are not on GitHub yet. `repo` is the backup repo, as owner/name. */
export type SyncStatus = { repo: string; unsynced: number; lastSavedAt: number | null };
/**
 * What "Save to GitHub" would do. `onlyOnGitHub` marks a note the app does not have at all, and `changedElsewhere`
 * means the repo has commits this app did not make.
 */
export type SavePlan = {
  commit: string;
  added: string[];
  updated: string[];
  removed: { title: string; onlyOnGitHub: boolean }[];
  images: string[];
  changedElsewhere: boolean;
};
/** What "Load from GitHub" would do. `unsynced` marks a note whose changes in the app would be lost. */
export type LoadPlan = { commit: string; added: string[]; replaced: { title: string; unsynced: boolean }[]; images: string[] };
