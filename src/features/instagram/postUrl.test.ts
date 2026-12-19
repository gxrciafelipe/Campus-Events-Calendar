import { describe, expect, it } from 'vitest';
import { parseInstagramPostUrl } from './postUrl';

const POST = 'https://www.instagram.com/p/Abc123_-x/';
const REEL = 'https://www.instagram.com/reel/Reel456/';

describe('parseInstagramPostUrl', () => {
  it.each([
    ['a post', 'https://www.instagram.com/p/Abc123_-x/', POST],
    ['a post without the trailing slash', 'https://www.instagram.com/p/Abc123_-x', POST],
    ['a reel', 'https://www.instagram.com/reel/Reel456/', REEL],
    ['a post without www', 'https://instagram.com/p/Abc123_-x/', POST],
    ['a post over http', 'http://www.instagram.com/p/Abc123_-x/', POST],
    ['a post with share tracking', 'https://www.instagram.com/p/Abc123_-x/?igsh=abc#top', POST],
    ['a reel with the account first', 'https://www.instagram.com/someone/reel/Reel456/', REEL],
    ['a post with spaces around it', '  https://www.instagram.com/p/Abc123_-x/  ', POST],
    ['a host in capitals', 'https://WWW.Instagram.com/p/Abc123_-x/', POST],
  ])('accepts %s', (_name, input, expected) => {
    expect(parseInstagramPostUrl(input)).toEqual({ ok: true, url: expected });
  });

  it.each([
    ['nothing', ''],
    ['blank space', '   '],
    ['text that is not an address', 'my favourite post'],
    ['an account', 'https://www.instagram.com/someone/'],
    ['a story', 'https://www.instagram.com/stories/someone/3000000000/'],
    ['the home page', 'https://www.instagram.com/'],
    ['a post with no code', 'https://www.instagram.com/p/'],
    ['a post with more path after the code', 'https://www.instagram.com/p/Abc123/extra/more/'],
    ['another site', 'https://example.com/p/Abc123/'],
    ['a look-alike host', 'https://www.instagram.com.evil.test/p/Abc123/'],
    ['another host with Instagram in the path', 'https://evil.test/www.instagram.com/p/Abc123/'],
    ['a script address', 'javascript:alert(1)'],
    ['a code with odd characters', 'https://www.instagram.com/p/Abc%20123/'],
  ])('refuses %s', (_name, input) => {
    const result = parseInstagramPostUrl(input);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).not.toBe('');
  });
});
