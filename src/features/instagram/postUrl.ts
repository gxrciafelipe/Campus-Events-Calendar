/** How many posts the app shows, however many the admin has saved. */
export const INSTAGRAM_POSTS_SHOWN = 6;

export type PostUrlResult = { ok: true; url: string } | { ok: false; message: string };

const CODE = /^[A-Za-z0-9_-]+$/;

/**
 * Reads an address the admin pasted and returns the one canonical spelling the database accepts,
 * `https://www.instagram.com/p/<code>/` or `/reel/<code>/`. Accounts, stories and anything that
 * is not on Instagram are refused. Query strings and fragments (share tracking) are dropped.
 */
export function parseInstagramPostUrl(input: string): PostUrlResult {
  const text = input.trim();
  if (text === '') return { ok: false, message: 'Paste the address of an Instagram post or reel.' };

  let address: URL;
  try {
    address = new URL(text);
  } catch {
    return { ok: false, message: 'That is not a web address.' };
  }
  const host = address.hostname.toLowerCase();
  if (
    (address.protocol !== 'https:' && address.protocol !== 'http:') ||
    (host !== 'instagram.com' && host !== 'www.instagram.com')
  ) {
    return { ok: false, message: 'That address is not on instagram.com.' };
  }

  // Share links sometimes put the account first: /<account>/p/<code>/.
  let parts = address.pathname.split('/').filter((part) => part !== '');
  if (parts.length === 3 && parts[0] !== 'p' && parts[0] !== 'reel') parts = parts.slice(1);
  const [kind, code] = parts;

  if ((kind !== 'p' && kind !== 'reel') || code === undefined || parts.length !== 2) {
    return {
      ok: false,
      message: 'Use the address of a single post or reel. Accounts and stories are not supported.',
    };
  }
  if (!CODE.test(code)) return { ok: false, message: 'That post address looks incomplete.' };

  return { ok: true, url: `https://www.instagram.com/${kind}/${code}/` };
}
