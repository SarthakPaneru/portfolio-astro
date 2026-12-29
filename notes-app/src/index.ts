import { createApp } from './app.ts';
import { runCleanup } from './cleanup.ts';

const app = createApp();

export default {
  fetch: app.fetch,
  scheduled: (_controller, env) => runCleanup(env),
} satisfies ExportedHandler<Env>;
