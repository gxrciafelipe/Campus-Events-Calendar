import { useQuery } from '@tanstack/react-query';
import type { Tables } from '../../lib/database.types';
import { authKeys } from './queryKeys';
import { useSession } from './useSession';
import { useSupabase } from './useSupabase';

export type Profile = Tables<'profiles'>;

/** The signed-in user's profile row, including `role`. Disabled while signed out or loading. */
export function useProfile() {
  const client = useSupabase();
  const session = useSession();
  const userId = session.status === 'signed-in' ? session.user.id : null;

  return useQuery({
    queryKey: authKeys.profile(userId ?? 'none'),
    enabled: userId !== null,
    queryFn: async (): Promise<Profile> => {
      if (userId === null) {
        throw new Error('Not signed in');
      }
      const { data, error } = await client.from('profiles').select('*').eq('id', userId).single();
      if (error) {
        throw error;
      }
      return data;
    },
  });
}
