# Private notes

A private, single-user notes app for `notes.sarthakpaneru.com.np`: a Cloudflare Worker, a D1 database and a React client.
Design and security: [../architecture/target-state.md](../architecture/target-state.md).

## Commands

Use the Node version in `../.nvmrc` (`nvm use 26`), then `npm install`.

| Command | What it does |
|---|---|
| `npm run dev` | Runs the app at http://localhost:8787 with a local database |
| `npm run check` | Type-checks everything |
| `npm test` | Runs the Worker tests in Cloudflare's runtime, with stand-ins for Google and GitHub, and the editor tests |
| `npm run migrate:local` / `migrate:remote` | Applies database migrations |
| `npm run deploy` | **Changes production.** Builds and deploys |

For local sign-in, copy `.dev.vars.example` to `.dev.vars`, fill it in, and run `npm run migrate:local` once.

## First deployment

### 1. Google sign-in

In the [Google Cloud console](https://console.cloud.google.com/), signed in with your personal account:

1. Create a project, for example `private-notes`. It needs no billing account.
2. Set up the OAuth consent screen: audience **External**, and leave the publishing status as **Testing**.
3. Add your own Gmail address as the only test user. Google then turns everyone else away before they reach the app.
4. Create an OAuth client of type **Web application** with these exact redirect URIs:
   - `https://notes.sarthakpaneru.com.np/auth/callback`
   - `http://localhost:8787/auth/callback`
5. Keep the client ID and secret for step 3.

### 2. Backup repo

1. Create a **private** GitHub repo named `notes-backup`, **with a README**. An empty repo has no branch to commit to.
2. Create a [fine-grained token](https://github.com/settings/personal-access-tokens/new): only that repo, and only the
   **Contents: Read and write** permission. Note its expiry date; the sync buttons stop working
   when it expires.

### 3. Cloudflare

Do not create the `notes` DNS record yourself. The deploy creates it, and refuses if a CNAME already exists there.

```sh
npx wrangler login
npx wrangler d1 create notes        # say no to editing the config; copy the database_id into wrangler.jsonc yourself
npm run migrate:remote

# Each command prompts for the value, so it stays out of your shell history.
npx wrangler secret put OWNER_EMAIL
npx wrangler secret put GOOGLE_CLIENT_ID
npx wrangler secret put GOOGLE_CLIENT_SECRET
npx wrangler secret put GITHUB_BACKUP_REPO     # SarthakPaneru/notes-backup
npx wrangler secret put GITHUB_BACKUP_TOKEN
npx wrangler secret put GITHUB_BLOG_TOKEN      # see "Publishing to the blog"

npm run deploy
```

### 4. Check it

1. Open the site and sign in. **This first sign-in pins your account as the owner**, so do it straight away.
2. Try another Google account in a private window. It must be refused.
3. Create a note, click **Save to GitHub**, and look for the commit in `notes-backup`.
4. In the Cloudflare dashboard, check the Worker's CPU time against the free plan's 10 ms.

Merge the branch, which adds the public site's footer link, only after this works.

### 5. Load the learning roadmap

Put its file in the backup repo:

```sh
git clone git@github.com:SarthakPaneru/notes-backup.git ~/Projects/Personal/notes-backup
cd ~/Projects/Personal/notes-backup
mkdir -p notes && cp ../notes-seed/notes/*.md notes/
git add notes && git commit -m "Add learning roadmap" && git push
```

Then click **Load from GitHub** in the app. Once the roadmap shows up, you can delete `notes-seed`.

## Updating the live app

Run the migration first. It does nothing if there is no new one.

```sh
npm run migrate:remote
npm run deploy
```

## Publishing to the blog

**Publish to blog** puts a copy of the open note on the public site. You see exactly what becomes public and confirm it.
The site rebuilds in about a minute. The **Blog** tab lists every post on the site.

Setup, once:

1. Create a [fine-grained token](https://github.com/settings/personal-access-tokens/new) for `portfolio-astro` only,
   with only the **Contents: Read and write** permission.
2. Run `npx wrangler secret put GITHUB_BLOG_TOKEN`.

Publishing commits to `main` of the site's repo, so run `git pull` before working on the site.

If a post does not appear, open the repo's **Actions** tab on GitHub. If the build failed, unpublish the post and the
site recovers.

## Images

Use the **Image** button, paste a screenshot, or drop a file into the rich text editor. PNG, JPEG, GIF and WebP work, and
large pictures are shrunk automatically. An image goes when the last note that shows it is deleted forever.

## Syncing with GitHub

Nothing syncs by itself. The app shows how many notes have changes that are not on GitHub yet.

| Button | What it does | When it asks first |
|---|---|---|
| **Save to GitHub** | Makes the repo match the app, including images, in one commit. Deleted notes are removed | Always, unless there is nothing new |
| **Load from GitHub** | Adds and replaces notes and images from the repo; keeps notes that are only in the app | Always, unless there is nothing new |

You can edit a note's file on github.com and then load it. Keep the header between the `---` lines, with text in double
quotes. If a file cannot be read, nothing is loaded and the app names the file.

## Operations

**Switch the app off.** Set `NOTES_ENABLED` to `"false"` in `wrangler.jsonc` and run `npm run deploy`. Every page then
returns 503, including the sync buttons.

**End every session.** Use *Sign out on all devices*, or:

```sh
npx wrangler d1 execute notes --remote --command "DELETE FROM sessions"
```

**Undo a bad deploy.** Run `npx wrangler rollback`. It restores the previous code, not the database.

**Recover from a bad change in the last 7 days.** Run `npx wrangler d1 time-travel info notes`, then
`npx wrangler d1 time-travel restore notes --timestamp=<time>`. This replaces the whole database.

**Restore from GitHub.** Sign in and click **Load from GitHub**. This works with a new, empty database too.

**Change the owner account.** Update the `OWNER_EMAIL` secret, then clear the pin. This also ends every session.
Existing notes stay assigned to the old account and cannot be loaded over, so first click **Save to
GitHub** and check the commit. This command then deletes them from the app; sign in as the new owner and load them back.

```sh
npx wrangler d1 execute notes --remote --command "DELETE FROM notes; DELETE FROM images; DELETE FROM owner"
```

## Troubleshooting

| Problem | Cause |
|---|---|
| Google shows `redirect_uri_mismatch` | The redirect URI in the Google console is not exactly the one above |
| "This Google account does not have access" for your own account | `OWNER_EMAIL` is wrong, or another account is already pinned |
| "Cross-site request blocked" locally | Start with `npm run dev`; plain `wrangler dev` rewrites the `Origin` header |
| "The token is invalid or expired" | Create a new token, then run `npx wrangler secret put GITHUB_BACKUP_TOKEN` for sync, or `GITHUB_BLOG_TOKEN` for publishing |
| Sync: "the repository is empty" | Add a README to `notes-backup` |
