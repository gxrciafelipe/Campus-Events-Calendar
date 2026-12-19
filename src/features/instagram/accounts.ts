import { INSTAGRAM_ACCOUNTS } from '../../lib/config';
import type { InstagramAccount } from '../../lib/config';

/** The configured accounts that have both a handle and a URL, in config order. */
export function configuredInstagramAccounts(): InstagramAccount[] {
  return INSTAGRAM_ACCOUNTS.filter((account) => account.handle !== '' && account.url !== '');
}
