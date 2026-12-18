import { useRef } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useSupabase } from '../auth';
import { toEventsQueryError } from '../events';
import type { EventsQueryError } from '../events';
import { orgsKeys } from '../orgs';
import { attendanceKeys } from './queries';
import type { AttendanceRequest, RequestStatus } from './queries';

/** Postgres "no data found": the person withdrew the request meanwhile, so there is nothing left. */
const WITHDRAWN = 'P0002';

type Decision = 'accepted' | 'declined';

interface Change {
  userId: string;
  decision: Decision;
}

function withStatus(list: AttendanceRequest[] | undefined, userId: string, status: RequestStatus) {
  return list?.map((request) => (request.user_id === userId ? { ...request, status } : request));
}

/**
 * Accepts or declines one attendance request. The request leaves the list at once and comes back
 * if the write fails. Accepting verifies the person, so the going list is fetched again after it.
 * Each person has one decision in flight at a time: taps on a row that comes back while its first
 * decision is still failing are ignored. Other rows are independent.
 */
export function useDecideAttendanceRequest(eventId: string) {
  const client = useSupabase();
  const queryClient = useQueryClient();
  const key = attendanceKeys.requests(eventId);
  const inFlight = useRef(new Set<string>());

  const mutation = useMutation<RequestStatus | null, EventsQueryError, Change>({
    networkMode: 'always',
    mutationFn: async ({ userId, decision }) => {
      const args = { event_id: eventId, user_id: userId };
      const { data, error } =
        decision === 'accepted'
          ? await client.rpc('accept_attendance_request', args)
          : await client.rpc('decline_attendance_request', args);
      if (error?.code === WITHDRAWN) return null;
      if (error) throw toEventsQueryError(error);
      return data === 'accepted' || data === 'declined' ? data : decision;
    },
    onSuccess: (status, { userId }) => {
      // Another host may have decided first; the list keeps what the database says.
      queryClient.setQueryData<AttendanceRequest[]>(key, (list) =>
        status === null
          ? list?.filter((request) => request.user_id !== userId)
          : withStatus(list, userId, status),
      );
      if (status === 'accepted') {
        void queryClient.invalidateQueries({ queryKey: orgsKeys.attendees(eventId) });
      }
    },
    onError: (_error, { userId }) => {
      queryClient.setQueryData<AttendanceRequest[]>(key, (list) =>
        withStatus(list, userId, 'pending'),
      );
    },
    onSettled: (_data, _error, { userId }) => {
      inFlight.current.delete(userId);
      // Other hosts decide too: have the next visit or focus fetch the truth.
      void queryClient.invalidateQueries({ queryKey: key, refetchType: 'none' });
    },
  });

  return {
    /** Decides `userId`'s request. The list changes before this returns. */
    decide: (userId: string, decision: Decision) => {
      if (inFlight.current.has(userId)) return;
      inFlight.current.add(userId);
      // A fetch landing after the optimistic write would put the request back.
      void queryClient.cancelQueries({ queryKey: key });
      queryClient.setQueryData<AttendanceRequest[]>(key, (list) =>
        withStatus(list, userId, decision),
      );
      mutation.mutate({ userId, decision });
    },
    isError: mutation.isError,
  };
}
