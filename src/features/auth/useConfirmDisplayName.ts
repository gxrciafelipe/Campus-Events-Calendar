import { useMutation, useQueryClient } from '@tanstack/react-query';
import { PROFILE_CONFIRMED_KEY } from './profileConfirmed';
import { authKeys } from './queryKeys';
import { useSupabase } from './useSupabase';

interface ConfirmDisplayNameInput {
  userId: string;
  displayName: string;
}

/** Saves the display name, then marks the account as past its first-run screen. */
export function useConfirmDisplayName() {
  const client = useSupabase();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ userId, displayName }: ConfirmDisplayNameInput) => {
      const { error: profileError } = await client
        .from('profiles')
        .update({ display_name: displayName })
        .eq('id', userId);
      if (profileError) {
        throw profileError;
      }
      const { error: userError } = await client.auth.updateUser({
        data: { [PROFILE_CONFIRMED_KEY]: true },
      });
      if (userError) {
        throw userError;
      }
    },
    onSuccess: (_data, { userId }) =>
      queryClient.invalidateQueries({ queryKey: authKeys.profile(userId) }),
  });
}
