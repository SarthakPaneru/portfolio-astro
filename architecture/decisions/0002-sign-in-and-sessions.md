# 0002: Google sign-in pinned to one account, with server-side sessions

Accepted by Sarthak, 2026-12-30 (requirements). Details chosen during implementation.

**Decision.**

- Authorization-code flow with state, nonce and PKCE, asking only for `openid email`.
- `OWNER_EMAIL` decides the first sign-in only, and Google must have verified the address. That sign-in pins the
  account's permanent `sub`, and later sign-ins must match it.
- Sessions are random tokens in a cookie, with only their hash in D1. They end after 24 hours idle or 7 days.
- `SameSite=Lax`, because `Strict` cookies are not sent on the redirect back from Google. An exact `Origin` check covers
  what `Lax` does not.

**Why.** An email address can change hands; `sub` cannot. Server-side sessions can be revoked at once, unlike
self-contained tokens.

**Alternatives.** Cloudflare Access would need less code, but puts sign-in rules in a dashboard instead of tested code.

**Consequences.** Changing the owner later means clearing the `owner` table as well as changing `OWNER_EMAIL`.
