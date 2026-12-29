# 0006: Publish notes to the public blog

Accepted by Sarthak, 2026-12-30. This is the one deliberate exception to "notes are never public".

**Decision.** A *Publish to blog* button commits a copy of one note to `src/content/blog/` in the public site's repo.
The site then rebuilds as it does for any other commit. A *Blog* tab lists every post on the site.

**Keeping private things private.**

- Publishing happens one note at a time, after a form, an exact preview and a confirmation.
- The server receives and publishes the previewed text itself, not "the note", so later or unnoticed edits cannot leak.
- Only the title, address, description, tags, text and images in the form are written. The note's ID is not.
- Later edits stay private until *Update the public post* is pressed, and the note says when its post is out of date.
- HTML in a note, including comments, is escaped. It appears in the preview exactly as visitors will see it.

**Keeping the site working.** One bad post would stop the whole site from building. The form and the server therefore
check lengths, the address, tags and that every image exists.

**The token.** Publishing uses a second fine-grained token with write access to the site's repo only. The app writes only
inside the blog folder, but someone who took over the app could use the token to change other site files.

**Alternatives.** Downloading a file and committing it by hand needs no token, but is slower. Serving posts from the
notes app would mix public and private content in one place.

**Consequences.** Unpublishing removes the page, but the text stays in the repo's public git history. The local clone of
the site falls behind after each publish, so run `git pull` before working on it.
