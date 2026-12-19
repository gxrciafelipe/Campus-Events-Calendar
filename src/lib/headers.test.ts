import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  cspSources,
  fillSupabaseOrigin,
  SUPABASE_ORIGIN_PLACEHOLDER,
  supabaseOrigin,
} from './headers';

// The file Cloudflare Pages serves, read as it is committed (the build fills in the marker).
const headersFile = readFileSync('public/_headers', 'utf8');
const policy = /^\s*Content-Security-Policy:\s*(.+)$/m.exec(headersFile)?.[1] ?? '';
const directives = policy.split(';').map((part) => part.trim().split(/\s+/));
const allSources = directives.flatMap(([, ...sources]) => sources);

describe('public/_headers Content-Security-Policy', () => {
  it('exists and sets a policy', () => {
    expect(policy).not.toBe('');
  });

  it('has no wildcard source', () => {
    expect(allSources.filter((source) => source.includes('*'))).toEqual([]);
  });

  it('never allows eval', () => {
    expect(policy).not.toContain('unsafe-eval');
    expect(policy).not.toContain('wasm-unsafe-eval');
  });

  it('allows scripts only from the site itself and Instagram, whose embed loads on request', () => {
    expect(cspSources(policy, 'script-src')).toEqual(["'self'", 'https://www.instagram.com']);
  });

  it('allows framing only of Instagram, for its post embeds', () => {
    expect(cspSources(policy, 'frame-src')).toEqual(['https://www.instagram.com']);
  });

  it('falls back to the site itself for anything not named', () => {
    expect(cspSources(policy, 'default-src')).toEqual(["'self'"]);
  });

  it('allows the Supabase project, and no other host, for data and flyer images', () => {
    for (const directive of ['connect-src', 'img-src']) {
      const hosts = cspSources(policy, directive).filter((source) => !source.startsWith("'"));
      expect(hosts.filter((host) => host !== 'blob:')).toEqual([SUPABASE_ORIGIN_PLACEHOLDER]);
    }
  });

  it('forbids plugins, framing and base-tag changes', () => {
    expect(cspSources(policy, 'object-src')).toEqual(["'none'"]);
    expect(cspSources(policy, 'frame-ancestors')).toEqual(["'none'"]);
    expect(cspSources(policy, 'base-uri')).toEqual(["'self'"]);
  });

  it('keeps the service worker and manifest from being cached', () => {
    expect(headersFile).toMatch(/^\/sw\.js\n\s+Cache-Control: no-cache$/m);
    expect(headersFile).toMatch(/^\/manifest\.webmanifest\n\s+Cache-Control: no-cache$/m);
  });
});

describe('public/_redirects', () => {
  it('sends every unknown path to the app, so a reload on a deep link works', () => {
    expect(readFileSync('public/_redirects', 'utf8').trim()).toBe('/* /index.html 200');
  });
});

describe('supabaseOrigin', () => {
  it.each([
    ['https://abcd.supabase.co', 'https://abcd.supabase.co'],
    ['  https://abcd.supabase.co/rest/v1/ ', 'https://abcd.supabase.co'],
    ['http://127.0.0.1:54321', 'http://127.0.0.1:54321'],
    [undefined, null],
    ['', null],
    ['not a url', null],
  ])('reads %j as %j', (input, expected) => {
    expect(supabaseOrigin(input)).toBe(expected);
  });
});

describe('fillSupabaseOrigin', () => {
  it('replaces every marker with the origin', () => {
    const filled = fillSupabaseOrigin(headersFile, 'https://abcd.supabase.co');
    expect(filled).not.toContain(SUPABASE_ORIGIN_PLACEHOLDER);
    expect(cspSources(filled, 'connect-src')).toEqual(["'self'", 'https://abcd.supabase.co']);
    expect(cspSources(filled, 'img-src')).toEqual(["'self'", 'blob:', 'https://abcd.supabase.co']);
  });

  it('drops the marker, leaving the site itself, when there is no origin', () => {
    const filled = fillSupabaseOrigin(headersFile, null);
    expect(filled).not.toContain(SUPABASE_ORIGIN_PLACEHOLDER);
    expect(cspSources(filled, 'connect-src')).toEqual(["'self'"]);
  });
});
