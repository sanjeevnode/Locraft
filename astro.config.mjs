// @ts-check
import { defineConfig } from 'astro/config';
import react from '@astrojs/react';
import sitemap from '@astrojs/sitemap';

// Set SITE_URL in Vercel (Project → Settings → Environment Variables) to the real domain.
const site = process.env.SITE_URL || 'https://locraft.sanjeevnode.in';

export default defineConfig({
  site,
  output: 'static',
  trailingSlash: 'never',
  build: { format: 'file' },
  // Fetch the next page before the click: on hover or focus by default, and on touch (see BaseLayout).
  prefetch: { prefetchAll: true, defaultStrategy: 'hover' },
  // In Chrome and Edge, prefetching prerenders the page (Speculation Rules), so opening it is near-instant.
  experimental: { clientPrerender: true },
  integrations: [
    react(),
    sitemap({ filter: (page) => !/\/(admin|offline|history)\b/.test(page) }),
  ],
});
