import { useQuery } from '@tanstack/react-query';
import { useSession, useSupabase } from '../auth';
import { toEventsQueryError } from '../events';
import type { EventsQueryError } from '../events';

export const notificationKeys = {
  settings: (userId: string) => ['notifications', 'settings', userId] as const,
  /** The push subscription of this browser, which no server knows until it is saved. */
  device: ['notifications', 'device'] as const,
};

/** The signed-in user's id, or `null` while signed out or loading. */
export function useUserId(): string | null {
  const session = useSession();
  return session.status === 'signed-in' ? session.user.id : null;
}

/** Whether push reminders are on for the person. No row yet means off. */
export function usePushEnabled() {
  const client = useSupabase();
  const userId = useUserId();

  return useQuery<boolean, EventsQueryError>({
    queryKey: notificationKeys.settings(userId ?? 'none'),
    enabled: userId !== null,
    queryFn: async () => {
      const { data, error } = await client
        .from('notification_settings')
        .select('push_enabled')
        .eq('user_id', userId ?? '')
        .maybeSingle();
      if (error) throw toEventsQueryError(error);
      return data?.push_enabled ?? false;
    },
  });
}
