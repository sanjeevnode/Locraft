// @ts-check
import { defineConfig } from 'astro/config';
import react from '@astrojs/react';
import sitemap from '@astrojs/sitemap';
import { existsSync } from 'node:fs';

// Set SITE_URL in Vercel (Project → Settings → Environment Variables) to the real domain.
const site = process.env.SITE_URL || 'https://locraft.sanjeevnode.in';

// `npm run dev` runs the same /api function Vercel runs (settings from .env, if there is one).
/** @type {import('vite').Plugin} */
const devApi = {
  name: 'locraft-dev-api',
  apply: 'serve',
  configureServer(server) {
    if (existsSync('.env')) process.loadEnvFile('.env');
    server.middlewares.use(async (req, res, next) => {
      if (!req.url?.startsWith('/api')) return next();
      const [{ handle }, { toRequest, sendResponse }] = await Promise.all([import('./api/index.js'), import('./scripts/serve.mjs')]);
      await sendResponse(res, await handle(await toRequest(req, `http://${req.headers.host}`)));
    });
  },
};

export default defineConfig({
  site,
  output: 'static',
  trailingSlash: 'never',
  build: { format: 'file' },
  // Fetch the next page before the click: on hover or focus by default, and on touch (see BaseLayout).
  prefetch: { prefetchAll: true, defaultStrategy: 'hover' },
  // In Chrome and Edge, prefetching prerenders the page (Speculation Rules), so opening it is near-instant.
  experimental: { clientPrerender: true },
  vite: { plugins: [devApi] },
  integrations: [
    react(),
    sitemap({ filter: (page) => !/\/(admin|offline|history)\b/.test(page) }),
  ],
});
