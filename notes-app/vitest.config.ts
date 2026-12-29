import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    projects: [
      {
        // Runs inside Cloudflare's runtime.
        plugins: [
          cloudflareTest(async () => ({
            wrangler: { configPath: './wrangler.jsonc' },
            miniflare: {
              bindings: {
                TEST_MIGRATIONS: await readD1Migrations('./migrations'),
                APP_ORIGIN: 'https://notes.test',
                OWNER_EMAIL: 'owner@example.com',
                GOOGLE_CLIENT_ID: 'client-id',
                GOOGLE_CLIENT_SECRET: 'client-secret',
                GITHUB_BACKUP_REPO: 'owner/notes-backup',
                GITHUB_BACKUP_TOKEN: 'github-token',
                BLOG_REPO: 'owner/site',
                GITHUB_BLOG_TOKEN: 'blog-token',
              },
            },
          })),
        ],
        test: { name: 'worker', include: ['test/worker/**/*.test.ts'] },
      },
      { test: { name: 'client', include: ['test/client/**/*.test.ts'], environment: 'happy-dom' } },
    ],
  },
});
