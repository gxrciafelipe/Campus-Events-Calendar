export const APP_NAME = 'Campus Events Calendar';
export const APP_SHORT_NAME = 'Campus Events';
export const APP_TAGLINE = 'Unofficial events calendar for Madonna University residents';
export const INDEPENDENCE_NOTICE =
  'Independent project. Not run by, endorsed by or affiliated with Madonna University.';
export const CAMPUS_TIME_ZONE = 'America/Detroit';
// Placeholder, not a working address: the owner replaces it before launch.
export const CONTACT_EMAIL = 'contact@example.invalid';
export interface InstagramAccount {
  /** Written without the @. */
  readonly handle: string;
  readonly url: string;
}
// Accounts shown in the footer and on the About page, in this order (PLAN.md Q10). An entry with an
// empty handle or URL is skipped; when no entry is left, every Instagram link is hidden.
export const INSTAGRAM_ACCOUNTS: readonly InstagramAccount[] = [
  { handle: 'madonnarezlife', url: 'https://www.instagram.com/madonnarezlife/' },
  { handle: 'mu_bsu', url: 'https://www.instagram.com/mu_bsu/' },
  { handle: 'madonnauniversity', url: 'https://www.instagram.com/madonnauniversity/' },
];
