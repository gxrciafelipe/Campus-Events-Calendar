import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useSupabase } from './useSupabase';

/** Signs out, then drops every cached query so the next person on this device sees none of it. */
export function useSignOut() {
  const client = useSupabase();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async () => {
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
