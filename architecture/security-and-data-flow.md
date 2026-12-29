# Private notes: security and data flow

## Signing in

```mermaid
sequenceDiagram
    participant B as Browser
    participant W as Notes Worker
    participant G as Google
    participant D as D1

    B->>W: GET /auth/login
    W-->>B: Redirect to Google, plus a 10-minute cookie with state, nonce and PKCE verifier
    B->>G: Sign in
    G-->>B: Redirect to /auth/callback with code and state
    B->>W: GET /auth/callback
    W->>W: Does state match the cookie?
    W->>G: Code, client secret and PKCE verifier
    G-->>W: ID token
    W->>G: Fetch public keys (cached)
    W->>W: Check signature, issuer, audience, expiry and nonce
    W->>D: Is this the pinned owner account?
    alt Not the owner
        W-->>B: "This Google account does not have access."
    else Owner
        W->>D: Store SHA-256 of a new random session token
        W-->>B: Session cookie, redirect to the notes
    end
```

The browser never supplies an email address or account ID. Both come from Google's signed token, fetched by the server.

## Every API and image request

1. Within the rate limit?
2. Did it come from the notes app itself? The server checks `Sec-Fetch-Site`, and `Origin` for anything that changes data.
3. Is there a valid session belonging to the pinned owner?
4. Every note query also filters by owner, so an ID alone is never enough.

A failure at any step returns no note data.

## Your requirements, and where each is met

| Requirement | How | Proven by |
|---|---|---|
| OAuth/OIDC with state, nonce and PKCE | `src/auth.ts`, using `oauth4webapi` | `test/worker/auth.test.ts`: forged state, wrong nonce, audience or issuer, expired token, bad signature |
| Never trust an email from the browser | Identity comes only from the verified ID token | Unverified and look-alike accounts are rejected |
| Only your account, enforced on the server | Google `sub` pinned at first sign-in, checked on every request | Every API route tested signed out, with a fake cookie, and against another owner's note |
| Secure sessions | `HttpOnly`, `Secure`, `SameSite=Lax`, `__Host-` cookie; ends after 24 hours idle or 7 days | Expiry, sign-out and sign-out-everywhere tests |
| CSRF protection | Exact `Origin` check on every write | Requests from the public site, another site and `null` are rejected |
| No public exposure, except notes you publish | Separate app and database; `private, no-store`; `noindex`; nothing in the bundle | Header tests; the public build contains no notes |
| Backed up to a private repo, by button only | `src/sync.ts` | `test/worker/sync.test.ts`, including a full restore, and that nothing contacts GitHub unless asked |

## Threats considered

| Threat | Defence | What remains |
|---|---|---|
| Someone else signs in | Pinned account ID; Google's test-user list blocks others earlier | Your Google account itself. Use a passkey or 2-step verification. |
| Script hidden in a note | Raw HTML is never rendered; strict content security policy | A flaw in the browser or React |
| A harmful file uploaded as an image | Type judged by content; SVG refused; `nosniff` | A flaw in the browser's image decoder |
| A compromised public site attacking notes | Separate origin; `Origin` check; `__Host-` cookies | None known |
| Stolen database | Session tokens are hashed | Note text is not encrypted by the app, so Cloudflare account access means note access |
| Publishing something by accident | One note at a time, exact preview, confirmation | Unpublished text stays in public git history |
| Stolen blog token | Limited to the site's repo; cannot change workflows | Whoever holds it can change the public site |
| Backup repo made public | Checked before each sync; syncing stops | Notes already in the repo would be exposed |
| Stolen backup token | Limited to one repo; loading always asks first | Whoever holds it can read and change the backup |
| Secrets in logs | Only error names are logged; request URLs are not | |

Google, Cloudflare and GitHub accounts are the real keys to these notes. Protect all three with 2-step verification.
