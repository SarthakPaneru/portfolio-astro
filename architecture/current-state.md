# Current architecture

Inspected 2026-12-29 at commit `7a5840a` of `portfolio-astro` (`main`). Reviewed by Sarthak and rechecked on
2026-12-30. This describes the site before private notes; see [target-state.md](target-state.md) for what they add.
Diagram: [current-state.mmd](current-state.mmd).

Each claim is marked **V** (verified from code, public APIs or live responses), **O** (stated by the owner),
**I** (inferred) or **U** (unknown).

## Summary

- The site is static: an Astro build on GitHub Pages, behind Cloudflare. There is no backend, database, login or
  secret in this repo. (V)
- GitHub Pages cannot run server code, so private notes need a new server-side component somewhere. (V)
- OrderFlow, PGJobs and BSDate exist only as local folders. None is a git repository yet. (V)

## Repositories

| Project | Where | Stack | Build | Status |
|---|---|---|---|---|
| Portfolio | `sarthak-site`, GitHub `SarthakPaneru/portfolio-astro` (public) | Astro 7, React 19, TypeScript, npm | `npm ci && npm run check && npm run build` | Live (V) |
| OrderFlow | `orderflow`, local only | Java 25, Spring Boot 4.2, PostgreSQL 18, RabbitMQ 4.4, Compose, Prometheus, Grafana | `./mvnw verify` | Not deployed. Last local reports: 91 tests, 0 failures (V) |
| PGJobs | `pgjobs`, local only | Java 21+ library with a Spring Boot 4 starter, Postgres | `./mvnw verify` | Not published. Last local reports: 45 tests, 0 failures (V) |
| BSDate | `bsdate`, local only | Java 17+ library with Jackson and Spring modules, plus a static demo in `docs/` | `./mvnw verify` | Not published. Last local reports: 147 tests, 0 failures (V) |

The test counts come from reports already on disk; the tests were not re-run.

What the three projects are:

- **OrderFlow**: four services running an order saga over RabbitMQ, with outbox, inbox, retries and dead-lettering.
- **PGJobs**: a background **job queue** on Postgres. It is not a job-listing application.
- **BSDate**: a Bikram Sambat date library covering 2000 to 2090 BS. Its table is cross-checked against five
  open-source converters, and years from 2084 are projections.

`orderflow`, `pgjobs` and `bsdate` return 404 from the public GitHub API, so they are private or were never pushed.
Their README badges, and BSDate's demo link, are therefore broken for visitors. (V)

## Portfolio application

| Area | Finding |
|---|---|
| Routes | `/`, `/about/`, `/projects/`, `/resume/`, `/blog/` (pages, posts, tags), `/search/`, `/rss.xml`, `/og/*.png`, 404. All generated at build time. (V) |
| Content | Markdown/MDX in `src/content/blog`; site data in `src/site.config.ts` and `src/data/`. (V) |
| Posts | One draft and no published posts, so the live blog, RSS feed and search index have no posts. (V) |
| Comments | Giscus, storing comments in GitHub Discussions. The repo and category IDs match GitHub. It renders only on post pages, so it is not visible anywhere yet. (V) |
| Comment login | Handled by giscus.app and GitHub. This site holds no GitHub token or OAuth app. (V) |
| Search | Pagefind static index, run in the browser. (V) |
| Environment variables | `SHOW_DRAFTS` (optional, build time). No secrets. (V) |

## Hosting and delivery

| Resource | Provider | Finding | In code today |
|---|---|---|---|
| DNS | Cloudflare | Nameservers `porter` and `ziggy`. Apex is proxied. No `www`, MX, TXT or CAA records. (V) | No |
| Domain registration | `.com.np` registry | Held by Sarthak. No yearly expiry, but an unused domain may be withdrawn. (O) | No |
| TLS | Cloudflare edge | Google Trust Services certificate for apex and wildcard, valid to 2027-02-06. TLS 1.2 and 1.3 only. (V) | No |
| Cloudflare to GitHub TLS mode | Cloudflare | Full (strict). (O) See the note below the table. | No |
| Site hosting | GitHub Pages | Deployed from Actions; custom domain attached. (V) | Workflow only |
| CI/CD | GitHub Actions | PRs build; pushes to `main` deploy. Both runs so far succeeded. (V) | Yes |
| Plans and spend | Cloudflare, GitHub | Pages is free for public repos. Other plans not visible. (U) | No |

**GitHub's "DNS check in progress".** Cloudflare's proxy hides GitHub's addresses, so GitHub cannot finish its check or
issue a certificate for the domain; its servers answer with a `*.github.io` one. (V) Full (strict) still works, because
Cloudflare [accepts a certificate matching the target hostname](https://developers.cloudflare.com/support/troubleshooting/http-status-codes/cloudflare-5xx-errors/error-526/).
That relies on the apex DNS record being a CNAME to `sarthakpaneru.github.io` (I); with A records, visitors would get
error 526.

Rollback today: revert the commit and push, or re-run an earlier workflow run. There is no separate staging site. (V)

There is no uptime monitoring or error tracking in the repo. (V) Dashboard-level monitoring is unknown. (U)

There is no personal AWS account, and AWS is out of scope. (O) Nothing in the portfolio uses it. (V)

## Issues found

| # | Issue | Why it matters | Suggested fix |
|---|---|---|---|
| 1 | **Fixed 2026-12-30.** `/blogs` was routed to an old Vercel blog with another author's branding. It now redirects to `/blog/`. (V) | | Optional: delete the unused Vercel project. |
| 2 | **Fixed 2026-12-30.** `http://` returned the page instead of redirecting to HTTPS. (V) | | |
| 3 | Rocket Loader rewrites every script, including the inline theme script. Still open on 2026-12-30. (V) | It delays that script, so dark-theme visitors may see a light flash (I). It also complicates a strict CSP. | Turn Rocket Loader off. |
| 4 | OrderFlow, PGJobs and BSDate have no git history or remote. (V) | No remote copy was found, so a disk failure could lose them. | `git init`, review, push. |
| 5 | `main` has no branch protection or rulesets. (V) | Any push deploys straight to production. | Require the build check to pass. |
| 6 | No CSP, `X-Content-Type-Options` or frame protection headers. (V) | Low risk for a static site, but needed for anything with a login. | Set on the notes app. |
| 7 | `npm audit --omit=dev` reports 7 advisories (2 high, 5 moderate). (V) | The advisories reviewed were in `domutils`, a dependency of the build, not a running server. | Wait for upstream updates. Do not run `npm audit fix --force`: it downgrades Astro to 5.x. |
| 8 | OrderFlow's Compose file publishes Postgres, RabbitMQ and Grafana on all interfaces with default passwords. (V) | Reachable from the local network while running. | Bind the ports to `127.0.0.1`. |

## Laptop, for the later lab work

Ryzen 5 7430U (12 threads), 30 GB RAM, 281 GB free, AMD-V with `/dev/kvm` present, Ubuntu 24.04. Docker is
installed, but the inspecting shell had no permission to use it. Terraform, Ansible, libvirt's `virsh`, Kind and
Minikube are not installed. The default `java` is 8, while the projects need 17, 21 and 25. (V)

## Still unknown

1. The Cloudflare plan, and any rules besides the one removed.
2. Whether the apex DNS record is a CNAME or A records.
