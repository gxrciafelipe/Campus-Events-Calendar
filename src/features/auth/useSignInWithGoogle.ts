import { useMutation } from '@tanstack/react-query';
import { rememberReturnPath } from './returnPath';
import { useSupabase } from './useSupabase';

export const CALLBACK_PATH = '/auth/callback';

/**
 * Starts the Google OAuth redirect. On success the browser leaves the app, so the mutation
 * only ever settles in the browser when starting the flow failed.
 * Pass `returnTo` to remember the page to come back to; omit it to keep the one already stored.
 */
export function useSignInWithGoogle() {
  const client = useSupabase();

  return useMutation({
    mutationFn: async (returnTo?: string) => {
      if (returnTo !== undefined) {
        rememberReturnPath(returnTo);
      }
      const { error } = await client.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: `${window.location.origin}${CALLBACK_PATH}` },
      });
      if (error) {
        throw error;
      }
    },
  });
}
