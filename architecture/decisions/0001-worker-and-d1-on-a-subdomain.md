# 0001: Cloudflare Worker and D1 on a separate subdomain

Accepted by Sarthak, 2026-12-30.

**Context.** The public site is static files on GitHub Pages, which cannot check a session or hold private data.

**Decision.** Run a Cloudflare Worker with a D1 database at `notes.sarthakpaneru.com.np`. Its code lives in `notes-app/`
in this repo, as a separate package with its own dependencies.

**Why.** Cloudflare already serves the domain, the free plan should cover one user, and the public site stays untouched.
A separate subdomain means scripts on the public site cannot read notes.

**Alternatives.** Spring Boot and Postgres on a server is closer to existing skills, but costs money and needs patching
and backups. Moving the whole site to a server-rendering host risks the public site for one private feature.

**Consequences.** A second runtime to learn, and some dependence on Cloudflare. The data is plain SQLite and the backups
are Markdown, so moving away later is practical.
