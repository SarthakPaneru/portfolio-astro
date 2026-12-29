import type { LoginError } from './auth.ts';

const ERRORS: Record<LoginError, string> = {
  cancelled: 'Sign-in was cancelled.',
  expired: 'That sign-in link expired. Please try again.',
  not_allowed: 'This Google account does not have access.',
  failed: 'Sign-in failed. Please try again.',
  rate_limited: 'Too many attempts. Wait a minute and try again.',
};

// data-cfasync="false" keeps Cloudflare's Rocket Loader away from the script.
const page = (title: string, head: string, body: string) => `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="robots" content="noindex, nofollow" />
    <title>${title}</title>
    <link rel="icon" type="image/svg+xml" href="/assets/favicon.svg" />
    <link rel="stylesheet" href="/assets/app.css" />${head}
  </head>
  <body>
    ${body}
  </body>
</html>
`;

export const appPage = () =>
  page('Private notes', '\n    <script type="module" src="/assets/app.js" data-cfasync="false"></script>', '<div id="app"></div>');

export function loginPage(error: string | undefined): string {
  const message = error && Object.hasOwn(ERRORS, error) ? ERRORS[error as LoginError] : '';
  return page(
    'Sign in · Private notes',
    '',
    `<main class="login">
      <span class="mark" aria-hidden="true">sp</span>
      <h1>Private notes</h1>
      <p class="muted">This area is only for the site owner.</p>
      ${message ? `<p class="notice error" role="alert">${message}</p>` : ''}
      <a class="button primary" href="/auth/login">Sign in with Google</a>
      <p><a class="muted" href="https://sarthakpaneru.com.np/">Back to sarthakpaneru.com.np</a></p>
    </main>`,
  );
}
