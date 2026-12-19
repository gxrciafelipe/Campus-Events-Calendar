import { useMutation, useQueryClient } from '@tanstack/react-query';
import { forgetThisBrowsersPush } from '../../lib/pushDevice';
import { useSupabase } from './useSupabase';

/**
 * Signs out, then drops every cached query so the next person on this device sees none of it.
 * First it stops this browser getting the person's reminders, which needs them still signed in.
 */
export function useSignOut() {
  const client = useSupabase();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async () => {
      await forgetThisBrowsersPush(client);
      const { error } = await client.auth.signOut();
      if (error) {
        throw error;
      }
    },
    onSuccess: () => {
      queryClient.clear();
    },
  });
}
