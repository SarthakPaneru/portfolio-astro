import { createApp } from './app.ts';

export default { fetch: createApp().fetch } satisfies ExportedHandler<Env>;
