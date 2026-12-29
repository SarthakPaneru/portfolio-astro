# sarthakpaneru.com.np

Personal site and blog for Sarthak Paneru. One Astro app, deployed as static files to GitHub Pages.

- **Pages:** home, about, projects, resume (HTML + PDF), blog with tags and pagination, search, 404
- **Blog:** Markdown/MDX posts with schema-checked frontmatter, drafts, table of contents, code highlighting
  (light/dark), copy buttons, reading time, RSS, sitemap, generated share images
- **Comments:** [Giscus](https://giscus.app) (GitHub Discussions) — no backend, no secrets
- **Search:** [Pagefind](https://pagefind.app), a static index built after `astro build`

## Develop

Requires Node 22.23.4+ (see `.nvmrc`).

```sh
nvm use          # or install Node from .nvmrc
npm install
npm run dev      # http://localhost:4321 — drafts are visible here
npm run check    # type-check .astro/.ts files
npm run build    # production build into dist/ + search index
npm run preview  # serve dist/ (search works here, not in dev)
```

`SHOW_DRAFTS=true npm run build` builds drafts too, for checking them in `preview`.

## Where things live

| What | File |
| --- | --- |
| Name, email, links, nav, Giscus settings | `src/site.config.ts` |
| Experience, skills, education | `src/data/resume.ts` |
| Projects | `src/data/projects.ts` |
| Resume PDF | `public/resume.pdf` |
| Blog posts | `src/content/blog/*.md(x)` |
| Post frontmatter schema | `src/content.config.ts` |
| Colors, fonts, spacing | `src/styles/global.css` |

Private notes are a separate app in [`notes-app/`](notes-app/README.md), with its own sign-in and deployment.
Architecture notes are in [`architecture/`](architecture/current-state.md).

## Writing a post

Publish a note from the [notes app](notes-app/README.md#publishing-to-the-blog), or create `src/content/blog/my-post.md` (served at `/blog/my-post/`):

```yaml
---
title: My post
description: One or two sentences for the list, search and link previews.
pubDate: 2027-01-15
tags: [java, spring-boot]
draft: false
---
```

`src/content/blog/writing-guide.mdx` is a draft that demonstrates every feature. Delete it once you have real posts.

## Enable comments

1. Make the GitHub repo public and enable **Discussions** (Settings → Features).
2. Install the [giscus app](https://github.com/apps/giscus) on the repo.
3. Create a Discussions category named `Comments` (type: Announcement, so only giscus can create threads).
4. Open [giscus.app](https://giscus.app), enter the repo, choose mapping **pathname**, and copy `data-repo-id` and
   `data-category-id` into `GISCUS` in `src/site.config.ts`.

Comments stay hidden until both IDs are set.

## Deploy (GitHub Pages)

`.github/workflows/deploy.yml` type-checks and builds every PR, and deploys `main` to Pages.

1. Push this repo to GitHub with `main` as the default branch.
2. Settings → Pages → Source: **GitHub Actions**.
3. Settings → Pages → Custom domain: `sarthakpaneru.com.np` (also in `public/CNAME`), then enable **Enforce HTTPS**.
4. Move the domain off the old `Portfolio-React` Pages site first — a custom domain can only be attached to one repo.

DNS stays the same if it already points at GitHub Pages. The old `/blogs` URL redirects to `/blog/`.
