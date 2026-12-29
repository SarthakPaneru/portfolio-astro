# Target architecture: private notes

Status: live at https://notes.sarthakpaneru.com.np since 2026-12-30.

```mermaid
flowchart LR
    owner([Sarthak's browser])
    visitor([Visitor browser])
    google[Google sign-in]

    subgraph cf[Cloudflare]
        worker[Worker: notes<br/>pages, sign-in, API]
        d1[(D1 database: notes)]
        proxy[Proxy]
    end

    subgraph gh[GitHub]
        pages[GitHub Pages<br/>public site]
        backup[(notes-backup<br/>private repo)]
    end

    visitor -->|sarthakpaneru.com.np| proxy --> pages
    owner -->|notes.sarthakpaneru.com.np| worker
    owner <-->|signs in| google
    worker <-->|exchanges code, checks token| google
    worker <--> d1
    worker <-->|only when a sync button is pressed| backup
    worker -->|only when a note is published| site[(portfolio-astro<br/>public repo)]
    site -->|rebuilds the site| pages
```

The public site stays static and shares no code or cookies with the notes app. It gains a footer link, and copies of
notes that are deliberately published to the blog.

## Parts

| Part | Where | Notes |
|---|---|---|
| Worker | `notes-app/src` | TypeScript with Hono. Serves pages and API; only reachable on the custom domain. |
| Browser app | `notes-app/client` | React, like the public site. Contains no notes; it loads them from the API after sign-in. |
| Database | Cloudflare D1 (SQLite) | Schema in `notes-app/migrations`. |
| Sync | `src/sync.ts`, private GitHub repo | One Markdown file per note, plus an `images` folder. Runs only from the two buttons in the app. |

## Data

`notes` holds the title, Markdown body, tags (a JSON array), pinned flag, a version number, and created, updated,
archived and deleted times. It also records whether the note has changes that are not on GitHub. Every note belongs to an `owner_subject`, which is Google's permanent account ID.

`owner` holds the single allowed account. `sessions` holds hashed session tokens. `images` holds pictures. `sync_state` holds the last
synced commit and the time of the last save to GitHub.

Compared with the brief's suggested model, tags live on the note instead of in two extra tables, so one statement saves
a note completely or not at all.

## Behaviour worth knowing

- Notes are edited as rich text or as Markdown, and always stored as Markdown.
- A new note is stored only once it has a title or text. Without a title, its first line is used.
- Edits save about a second after typing stops. If saving fails, the text stays on screen and leaving the note is blocked.
- If a note changed in another tab or device, the app asks which version to keep.
- *Save to GitHub* and *Load from GitHub* are the only ways notes move between the app and the repo.
- Deleted notes stay in the trash until they are restored or deleted forever by hand. Nothing in the app is scheduled.
  Saving to GitHub leaves deleted notes out, though that repo's history keeps earlier text.
- A note can be published to the blog as a copy. Later edits stay private until the post is updated.
- Images can be picked, pasted or dropped into a note. They are shrunk first and stored privately.
- Images from other websites do not load in notes, because loading them would reveal when a note is read.

## Cost

Expected to be zero for one person. The free limits are
[100,000 Worker requests a day and 10 ms of CPU per request](https://developers.cloudflare.com/workers/platform/pricing/), and
[5 million rows read and 100,000 written a day](https://developers.cloudflare.com/d1/platform/limits/). At a free limit,
requests fail; nothing is billed. CPU time has not been measured on Cloudflare yet; check it after the first deploy.

## Decisions

- [0001: Cloudflare Worker and D1 on a separate subdomain](decisions/0001-worker-and-d1-on-a-subdomain.md)
- [0002: Google sign-in pinned to one account, with server-side sessions](decisions/0002-sign-in-and-sessions.md)
- [0003: Sync with a private GitHub repo, by hand](decisions/0003-manual-sync-with-private-github-repo.md)
- [0004: Rich text editor that still stores Markdown](decisions/0004-rich-text-editor-over-markdown.md)
- [0005: Images in the D1 database](decisions/0005-images-in-d1.md)
- [0006: Publish notes to the public blog](decisions/0006-publish-notes-to-the-blog.md)
