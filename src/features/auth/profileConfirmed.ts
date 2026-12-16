import type { User } from '@supabase/supabase-js';

/**
 * Set on the auth user once they have confirmed their display name. It only decides whether the
 * first-run screen shows; it grants nothing, so it does not need to be tamper-proof.
 */
export const PROFILE_CONFIRMED_KEY = 'display_name_confirmed';

export function isProfileConfirmed(user: User): boolean {
  return user.user_metadata[PROFILE_CONFIRMED_KEY] === true;
}
