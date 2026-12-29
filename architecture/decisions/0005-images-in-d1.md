# 0005: Images in the D1 database

Accepted by Sarthak, 2026-12-30: images only, on the free plan.

**Decision.** Images are stored in D1 beside the notes, and *Save to GitHub* includes them.

**How it works.**

- The browser shrinks pictures to at most 2000 pixels and 1.4 MB before uploading. Photos are re-encoded, which also
  removes hidden details such as location.
- The server accepts PNG, JPEG, GIF and WebP, judged by the file's contents. SVG is refused because it can hold scripts.
- An image's name is the SHA that git gives the file. The same picture is stored once, and comparing with GitHub needs
  no downloads.
- Notes link to `../images/<name>`, which works in the app and when reading the note on GitHub.
- Viewing an image needs the same sign-in as the notes.
- Uploads stop at 300 MB of images, which leaves room for notes in the free plan's
  [500 MB per database](https://developers.cloudflare.com/d1/platform/limits/).
- GitHub holds only images shown by notes outside the trash.
- An image is deleted together with the last note that shows it, when that note is deleted forever.

**Alternatives.** Cloudflare R2 allows larger files and video, but needs an R2 subscription on the account.

**Consequences.** No video, audio or PDFs. Git history keeps every image ever saved, so the backup repo only grows.
Moving to R2 later means copying the files; links in notes can stay the same.
