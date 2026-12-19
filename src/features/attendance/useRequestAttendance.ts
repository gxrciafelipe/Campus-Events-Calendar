import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useSession, useSupabase } from '../auth';
import { toEventsQueryError } from '../events';
import type { EventsQueryError } from '../events';
import { attendanceKeys } from './queries';
import type { MyAttendance } from './queries';

/** Postgres "unique violation": a request for this event already exists, maybe from another tab. */
const ALREADY_REQUESTED = '23505';

/**
 * Asks the event's hosts to confirm the signed-in user was there. The database fills in who is
 * asking. On success the dialog shows the request as pending; if one already existed, its real
 * status is fetched instead.
 */
export function useRequestAttendance(eventId: string) {
  const client = useSupabase();
  const queryClient = useQueryClient();
  const session = useSession();
  const userId = session.status === 'signed-in' ? session.user.id : null;

  return useMutation<'sent' | 'exists', EventsQueryError>({
    // Fail at once while offline, with the inline error, instead of waiting for a connection.
    networkMode: 'always',
    mutationFn: async () => {
      const { error } = await client.from('attendance_requests').insert({ event_id: eventId });
      if (error?.code === ALREADY_REQUESTED) return 'exists';
      if (error) throw toEventsQueryError(error);
      return 'sent';
    },
    onSuccess: (outcome) => {
      if (userId === null) return;
      const key = attendanceKeys.mine(userId, eventId);
      if (outcome === 'exists') {
        void queryClient.invalidateQueries({ queryKey: key });
        return;
      }
      queryClient.setQueryData<MyAttendance>(key, (mine) => ({
        request: 'pending',
        verified: mine?.verified ?? false,
      }));
    },
  });
}
