# 0003: Sync with a private GitHub repo, by hand

Accepted by Sarthak, 2026-12-30. Replaces an earlier draft that backed up every hour.

**Decision.** Two buttons, and nothing scheduled:

- **Save to GitHub** makes the repo match the app, in one commit. Notes in the trash are left out, so deleting a note
  removes its file at the next save.
- **Load from GitHub** adds and replaces notes from the repo. It first lists what it will do and waits for a yes.

Each note is one Markdown file. The app uses a fine-grained token limited to that repo, and checks that the repo is
still private before every sync.

**Safeguards.**

- Saving first lists the notes it will add, update and remove, and waits for a yes. It warns about notes that exist only
  on GitHub, and about commits the app did not make, such as an edit on github.com.
- An app with no notes can never empty the repo.
- Loading keeps notes that exist only in the app, and warns by name when it would replace unsaved changes.
- If any file cannot be read, loading changes nothing and names the file.
- The app always shows how many notes have changes that are not on GitHub.

**Alternatives.** A scheduled backup needs no remembering, but Sarthak prefers to choose when notes leave the app.
Merging both sides automatically would hide conflicts instead of showing them. Encrypting the files would hide them from
GitHub, but losing the key would lose the backup.

**Consequences.**

- The backup is only as fresh as the last click. D1's own
  [7-day point-in-time recovery](https://developers.cloudflare.com/d1/platform/limits/) is the only cover for newer edits.
- GitHub can technically read the notes. Do not store passwords or keys in them.
- Git history keeps deleted notes. Removing one completely means rewriting that repo's history.
- A deleted note comes back on loading if the app was not saved to GitHub after deleting it. The app warns first.
- A note in the trash has no copy on GitHub's current branch, only in its history.
