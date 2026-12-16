import { readReturnPath, rememberReturnPath, sanitizeReturnPath } from './returnPath';

describe('sanitizeReturnPath', () => {
  it.each([
    ['a plain path', '/about', '/about'],
    ['a path with a query and hash', '/day?date=2026-12-15#top', '/day?date=2026-12-15#top'],
    ['the root', '/', '/'],
    ['an absolute URL to another site', 'https://evil.example/', '/'],
    ['a protocol-relative URL', '//evil.example', '/'],
    ['a backslash trick', '/\\evil.example', '/'],
    ['a path with a line break', '/a\nb', '/'],
    ['no leading slash', 'about', '/'],
    ['the sign-in page', '/sign-in', '/'],
    ['the sign-in page with a query', '/sign-in?x=1', '/'],
    ['the callback page', '/auth/callback', '/'],
    ['the sign-up redirect', '/sign-up', '/'],
    ['not a string', 42, '/'],
    ['undefined', undefined, '/'],
    ['null', null, '/'],
  ])('maps %s', (_label, input, expected) => {
    expect(sanitizeReturnPath(input)).toBe(expected);
  });
});

describe('remembering the return path', () => {
  beforeEach(() => window.sessionStorage.clear());

  it('defaults to the calendar when nothing is stored', () => {
    expect(readReturnPath()).toBe('/');
  });

  it('gives back the stored path', () => {
    rememberReturnPath('/about');
    expect(readReturnPath()).toBe('/about');
  });

  it('refuses to store an unsafe path', () => {
    rememberReturnPath('https://evil.example/');
    expect(readReturnPath()).toBe('/');
  });
});
