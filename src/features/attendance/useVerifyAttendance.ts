import { useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useSupabase } from '../auth';
import { toEventsQueryError } from '../events';
import type { EventsQueryError } from '../events';
import { orgsKeys } from '../orgs';
import type { Attendee } from '../orgs';

/** Postgres "unique violation": the person is already marked, which is what the host asked for. */
const ALREADY_MARKED = '23505';

interface Change {
  userId: string;
  attended: boolean;
}

function withVerified(list: Attendee[] | undefined, userId: string, verified: boolean) {
  return list?.map((attendee) =>
    attendee.user_id === userId ? { ...attendee, verified } : attendee,
  );
}

/**
 * Marks one person as attended at the event, or undoes it. The list shows the change at once and
 * puts that one person back if the write fails. Each person has one request at a time: taps on a
 * row that is saving are ignored. Other rows are independent.
 */
export function useVerifyAttendance(eventId: string) {
  const client = useSupabase();
  const queryClient = useQueryClient();
  const key = orgsKeys.attendees(eventId);
  const inFlight = useRef(new Set<string>());
  const [saving, setSaving] = useState<ReadonlySet<string>>(new Set());

  function release(userId: string) {
    inFlight.current.delete(userId);
    setSaving(new Set(inFlight.current));
  }

  const mutation = useMutation<undefined, EventsQueryError, Change>({
    // Fail at once while offline, with the inline error, instead of waiting for a connection.
    networkMode: 'always',
    mutationFn: async ({ userId, attended }) => {
      if (attended) {
        const { error } = await client
          .from('attendance_verifications')
          .insert({ event_id: eventId, user_id: userId });
        if (error && error.code !== ALREADY_MARKED) throw toEventsQueryError(error);
      } else {
        const { error } = await client
          .from('attendance_verifications')
          .delete()
          .eq('event_id', eventId)
          .eq('user_id', userId);
        if (error) throw toEventsQueryError(error);
      }
      return undefined;
    },
    onError: (_error, { userId, attended }) => {
      // Only this person goes back; rows changed meanwhile keep their new state.
      queryClient.setQueryData<Attendee[]>(key, (list) => withVerified(list, userId, !attended));
    },
    onSettled: (_data, _error, { userId }) => {
      release(userId);
      // Other hosts mark people too: have the next visit or focus fetch the truth, without a refetch
      // now that could flash an older list over this change.
      void queryClient.invalidateQueries({ queryKey: key, refetchType: 'none' });
    },
  });

  return {
    /** Sets whether `userId` attended. The list changes before this returns. */
    setAttended: (userId: string, attended: boolean) => {
      if (inFlight.current.has(userId)) return;
      inFlight.current.add(userId);
      setSaving(new Set(inFlight.current));
      // A fetch landing after the optimistic write would put the old state back.
      void queryClient.cancelQueries({ queryKey: key });
      queryClient.setQueryData<Attendee[]>(key, (list) => withVerified(list, userId, attended));
      mutation.mutate({ userId, attended });
    },
    /** People whose change is still saving. */
    saving,
    isError: mutation.isError,
  };
}
