import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { APP_NAME, INDEPENDENCE_NOTICE } from './config';
import { createManifest, FLYER_CACHE, isFlyerRequest, readTokenColor } from './pwa';

// `css: false` in the test config empties CSS imports, so read the real file.
const tokensCss = readFileSync('src/styles/tokens.css', 'utf8');

function request(url: string, method = 'GET') {
  return { url: new URL(url), request: { method } };
}

describe('createManifest', () => {
  const manifest = createManifest(tokensCss);

  it('is named after the app and installs as a standalone app', () => {
    expect(manifest.name).toBe(APP_NAME);
    expect(manifest.display).toBe('standalone');
    expect(manifest.start_url).toBe('/');
  });

  it('carries the independence notice in its description', () => {
    expect(manifest.description).toContain(INDEPENDENCE_NOTICE);
  });

  it('takes the theme color from the header bar and the splash color from the page', () => {
    expect(manifest.theme_color).toBe(readTokenColor(tokensCss, '--brand', 'light'));
    expect(manifest.background_color).toBe(readTokenColor(tokensCss, '--bg', 'light'));
  });

  it('offers 192 and 512 pixel icons and a maskable one', () => {
    const find = (sizes: string, purpose: string) =>
      manifest.icons.find((icon) => icon.sizes === sizes && icon.purpose === purpose);
    expect(find('192x192', 'any')).toBeDefined();
    expect(find('512x512', 'any')).toBeDefined();
    expect(find('512x512', 'maskable')).toBeDefined();
  });
});

describe('readTokenColor', () => {
  it.each([
    ['--bg', 'light', '#ffffff'],
    ['--bg', 'dark', '#0e1218'],
    ['--primary', 'light', '#0e4c90'],
    ['--primary', 'dark', '#8db9f4'],
    ['--brand', 'light', '#0e4c90'],
    ['--brand', 'dark', '#123c6e'],
  ] as const)('reads %s in %s mode', (token, scheme, expected) => {
    expect(readTokenColor(tokensCss, token, scheme)).toBe(expected);
  });

  it('throws for a token that does not exist', () => {
    expect(() => readTokenColor(tokensCss, '--nope', 'light')).toThrow();
  });
});

describe('isFlyerRequest', () => {
  const supabase = 'https://abc.supabase.co';

  it.each([
    [`${supabase}/storage/v1/object/public/flyers/org/event/a.webp`, 'GET', true],
    [`${supabase}/rest/v1/events?select=id`, 'GET', false],
    [`${supabase}/auth/v1/token?grant_type=refresh_token`, 'GET', false],
    [`${supabase}/realtime/v1/websocket`, 'GET', false],
    [`${supabase}/storage/v1/object/flyers/org/event/a.webp`, 'GET', false],
    [`${supabase}/storage/v1/object/public/flyers/org/event/a.webp`, 'POST', false],
    ['https://example.test/assets/index-abc.js', 'GET', false],
  ])('%s (%s) is cached: %s', (url, method, cached) => {
    expect(isFlyerRequest(request(url, method))).toBe(cached);
  });

  it('caps the flyer cache by count and by age', () => {
    expect(FLYER_CACHE.maxEntries).toBeGreaterThan(0);
    expect(FLYER_CACHE.maxAgeSeconds).toBeGreaterThan(0);
  });
});
