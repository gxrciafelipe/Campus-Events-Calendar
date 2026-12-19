import { APP_NAME, APP_SHORT_NAME, APP_TAGLINE, INDEPENDENCE_NOTICE } from './config.ts';

// Plain module with no DOM access: `vite.config.ts` imports it at build time.

type Scheme = 'light' | 'dark';

/**
 * Reads one color token from `tokens.css`, so the manifest and the page chrome never carry a
 * second copy of a hex value. Light values live in the first `:root` block, dark ones in the
 * `prefers-color-scheme: dark` block.
 */
export function readTokenColor(css: string, token: string, scheme: Scheme): string {
  const darkStart = css.indexOf('prefers-color-scheme: dark');
  if (darkStart < 0) throw new Error('No dark color scheme block found in tokens.css');
  const source = scheme === 'dark' ? css.slice(darkStart) : css.slice(0, darkStart);
  const match = new RegExp(`${token}:\\s*(#[0-9a-fA-F]{6})\\s*;`).exec(source);
  if (!match?.[1]) throw new Error(`Color token ${token} (${scheme}) not found in tokens.css`);
  return match[1];
}

export interface WebManifest {
  id: string;
  name: string;
  short_name: string;
  description: string;
  lang: string;
  start_url: string;
  scope: string;
  display: 'standalone';
  theme_color: string;
  background_color: string;
  icons: Array<{ src: string; sizes: string; type: string; purpose: 'any' | 'maskable' }>;
}

/** The manifest. The theme color is the header bar's, the splash background the page's. */
export function createManifest(tokensCss: string): WebManifest {
  const background = readTokenColor(tokensCss, '--bg', 'light');
  const brand = readTokenColor(tokensCss, '--brand', 'light');
  return {
    id: '/',
    name: APP_NAME,
    short_name: APP_SHORT_NAME,
    description: `${APP_TAGLINE}. ${INDEPENDENCE_NOTICE}`,
    lang: 'en',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    theme_color: brand,
    background_color: background,
    icons: [
      { src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/pwa-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      {
        src: '/pwa-maskable-512x512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
  };
}

/**
 * The only request the service worker caches at runtime: public flyer files in Supabase
 * Storage (bucket `flyers`, see `FLYERS_BUCKET` in `flyers.ts`). Written as a self-contained
 * arrow function because Workbox copies its source into the generated worker. Supabase API
 * calls (`/rest/`, `/auth/`, `/realtime/`) never match, so they always go to the network.
 */
export const isFlyerRequest = ({ url, request }: { url: URL; request: { method: string } }) =>
  request.method === 'GET' && url.pathname.startsWith('/storage/v1/object/public/flyers/');

export const FLYER_CACHE = {
  name: 'flyers',
  /** The size cap: the oldest flyer goes when the 61st arrives. */
  maxEntries: 60,
  /** The age cap: 30 days. Flyer file names are random, so a cached copy never goes stale. */
  maxAgeSeconds: 30 * 24 * 60 * 60,
} as const;
