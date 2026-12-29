// @ts-check
import { defineConfig } from 'astro/config';
import mdx from '@astrojs/mdx';
import react from '@astrojs/react';
import sitemap from '@astrojs/sitemap';

export default defineConfig({
  site: 'https://sarthakpaneru.com.np',
  trailingSlash: 'always',
  integrations: [mdx(), react(), sitemap()],
  // The old blog lived under /blogs; keep those links working.
  redirects: {
    '/blogs': '/blog/',
  },
  markdown: {
    shikiConfig: {
      themes: { light: 'github-light', dark: 'github-dark' },
      wrap: false,
    },
  },
});
