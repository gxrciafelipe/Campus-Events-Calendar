// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('search and crawler basics', () => {
  it('serves a real robots.txt, not the single-page fallback', () => {
    const robots = readFileSync('public/robots.txt', 'utf8');

    expect(robots).toMatch(/^User-agent: \*$/m);
    expect(robots).not.toMatch(/<html/i);
  });

  it('has a meta description filled from the app config at build time', () => {
    const html = readFileSync('index.html', 'utf8');

    expect(html).toContain('<meta name="description" content="__APP_DESCRIPTION__" />');
  });
});
