import { useQuery } from '@tanstack/react-query';
import { useSession, useSupabase } from '../auth';
import { EventsQueryError, toEventsQueryError } from '../events';

export const attendanceKeys = {
  all: ['attendance'] as const,
  /** The signed-in user's own request and verification at one event. */
  mine: (userId: string, eventId: string) => ['attendance', 'mine', userId, eventId] as const,
  /** An event's requests with names, for its hosts and the admin. */
  requests: (eventId: string) => ['attendance', 'requests', eventId] as const,
};

export type RequestStatus = 'pending' | 'accepted' | 'declined';

export interface MyAttendance {
  /** The user's request at the event, or null when they sent none. */
  request: RequestStatus | null;
  /** Whether a host has confirmed the user attended, by either path. */
  verified: boolean;
}

export interface AttendanceRequest {
  user_id: string;
  display_name: string;
  status: RequestStatus;
  created_at: string;
}

function toStatus(value: string): RequestStatus {
  return value === 'accepted' || value === 'declined' ? value : 'pending';
}

/** Only dropped connections are worth a retry; permission answers will not change. */
function retryNetworkOnce(failureCount: number, error: Error): boolean {
  return error instanceof EventsQueryError && error.kind === 'network' && failureCount < 1;
}

/**
 * The signed-in user's attendance request and verification at the event. Pass `enabled` only when
 * the event can take a request, so the dialog asks nothing outside the window.
 */
export function useMyAttendance(eventId: string, enabled: boolean) {
  const client = useSupabase();
  const session = useSession();
  const userId = session.status === 'signed-in' ? session.user.id : null;

  return useQuery<MyAttendance, EventsQueryError>({
    queryKey: attendanceKeys.mine(userId ?? 'none', eventId),
    enabled: enabled && userId !== null,
    retry: retryNetworkOnce,
    queryFn: async () => {
      const [request, verification] = await Promise.all([
        client
          .from('attendance_requests')
          .select('status')
          .eq('event_id', eventId)
          .eq('user_id', userId ?? '')
          .maybeSingle(),
        client
          .from('attendance_verifications')
          .select('event_id')
          .eq('event_id', eventId)
          .eq('user_id', userId ?? '')
          .maybeSingle(),
      ]);
      if (request.error) throw toEventsQueryError(request.error);
      if (verification.error) throw toEventsQueryError(verification.error);
      return {
        request: request.data ? toStatus(request.data.status) : null,
        verified: verification.data !== null,
      };
    },
  });
}

/**
 * The event's attendance requests with the requesters' names, oldest first. The database answers
 * only hosts and the admin; anyone else gets no rows. Pass `enabled` only for them.
 */
export function useEventAttendanceRequests(eventId: string, enabled: boolean) {
  const client = useSupabase();

  return useQuery<AttendanceRequest[], EventsQueryError>({
    queryKey: attendanceKeys.requests(eventId),
    enabled: enabled && eventId !== '',
    retry: retryNetworkOnce,
    queryFn: async () => {
      const { data, error } = await client.rpc('event_attendance_requests', { event_id: eventId });
      if (error) throw toEventsQueryError(error);
      return data.map((row) => ({ ...row, status: toStatus(row.status) }));
    },
  });
}
