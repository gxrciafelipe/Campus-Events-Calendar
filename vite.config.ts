import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import type { Plugin } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { configDefaults, defineConfig } from 'vitest/config';
import { fillSupabaseOrigin, supabaseOrigin } from './src/lib/headers.ts';
import { APP_TAGLINE } from './src/lib/config.ts';
import { createManifest, FLYER_CACHE, isFlyerRequest, readTokenColor } from './src/lib/pwa.ts';

const tokensCss = readFileSync(new URL('./src/styles/tokens.css', import.meta.url), 'utf8');

/** Fills the browser-chrome colors and the meta description in index.html from the design tokens and config. */
const themeColors: Plugin = {
  name: 'theme-colors',
  transformIndexHtml: {
    order: 'pre',
    handler: (html) =>
      html
        .replaceAll('__THEME_COLOR_LIGHT__', readTokenColor(tokensCss, '--brand', 'light'))
        .replaceAll('__THEME_COLOR_DARK__', readTokenColor(tokensCss, '--brand', 'dark'))
        .replaceAll('__APP_DESCRIPTION__', APP_TAGLINE),
  },
};

/** Preloads the Latin font file, so text paints in Inter without waiting for the CSS to be parsed. */
const preloadFont: Plugin = {
  name: 'preload-font',
  transformIndexHtml: {
    order: 'post',
    handler: (_html, ctx) => {
      const font = Object.keys(ctx.bundle ?? {}).find((name) =>
        /inter-latin-wght-normal-.*\.woff2$/.test(name),
      );
      if (font === undefined) return [];
      return [
        {
          tag: 'link',
          attrs: {
            rel: 'preload',
            href: `/${font}`,
            as: 'font',
            type: 'font/woff2',
            // Fonts are fetched in anonymous CORS mode, so the preload has to match or it is wasted.
            crossorigin: '',
          },
          injectTo: 'head-prepend',
        },
      ];
    },
  },
};

/**
 * Puts the Supabase project's origin into the built `_headers`, so the Content-Security-Policy
 * allows exactly that host and the repo never names a project. The origin comes from the variable
 * the app itself reads.
 */
const headersOrigin = (): Plugin => {
  let root = '';
  let outDir = '';
  let url: string | undefined;
  return {
    name: 'headers-origin',
    apply: 'build',
    configResolved(config) {
      root = config.root;
      outDir = config.build.outDir;
      const value: unknown = config.env.VITE_SUPABASE_URL;
      url = typeof value === 'string' ? value : undefined;
    },
    closeBundle() {
      const file = resolve(root, outDir, '_headers');
      if (!existsSync(file)) return;
      const origin = supabaseOrigin(url);
      if (origin === null) {
        this.warn(
          'VITE_SUPABASE_URL is not a URL: the Content-Security-Policy will block Supabase.',
        );
      }
      writeFileSync(file, fillSupabaseOrigin(readFileSync(file, 'utf8'), origin));
    },
  };
};

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    themeColors,
    preloadFont,
    headersOrigin(),
    VitePWA({
      // The page asks the person before it swaps in a new version: see UpdatePrompt.
      registerType: 'prompt',
      manifest: createManifest(tokensCss),
      includeAssets: ['icon.svg', 'apple-touch-icon.png'],
      workbox: {
        // The app shell. Supabase API calls are cross-origin and have no runtime route, so the
        // worker never caches them; event data is cached by TanStack Query instead.
        globPatterns: ['**/*.{js,css,html,woff2,png,svg}'],
        navigateFallback: 'index.html',
        cleanupOutdatedCaches: true,
        // Push and notification-click handlers: public/push-handlers.js.
        importScripts: ['push-handlers.js'],
        runtimeCaching: [
          {
            urlPattern: isFlyerRequest,
            handler: 'CacheFirst',
            options: {
              cacheName: FLYER_CACHE.name,
              expiration: {
                maxEntries: FLYER_CACHE.maxEntries,
                maxAgeSeconds: FLYER_CACHE.maxAgeSeconds,
                purgeOnQuotaError: true,
              },
              // Plain <img> loads of another origin come back opaque (status 0).
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
      },
    }),
  ],
  build: {
    rolldownOptions: {
      output: {
        // Libraries the calendar needs on first load, in chunks of their own: they change far less
        // often than the app code, so a deploy leaves them in the browser cache. Libraries only a
        // lazy route uses are left out on purpose, or they would be fetched up front.
        codeSplitting: {
          groups: [
            { name: 'vendor-react', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/ },
            { name: 'vendor-router', test: /node_modules[\\/]react-router[\\/]/ },
            { name: 'vendor-supabase', test: /node_modules[\\/]@supabase[\\/]/ },
            { name: 'vendor-query', test: /node_modules[\\/]@tanstack[\\/]/ },
            { name: 'vendor-dates', test: /node_modules[\\/](date-fns|@date-fns)[\\/]/ },
          ],
        },
      },
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test/setup.ts'],
    // Edge Functions are Deno code with Deno tests, run by `deno test` (CI's functions job).
    exclude: [...configDefaults.exclude, 'supabase/functions/**'],
    css: false,
    alias: {
      // The real module exists only inside a Vite build with the PWA plugin.
      'virtual:pwa-register/react': fileURLToPath(
        new URL('./src/test/pwaRegisterStub.ts', import.meta.url),
      ),
    },
  },
});
