import { useRef } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { QueryClient, QueryKey } from '@tanstack/react-query';
import { useSession, useSupabase } from '../auth';
import { queryKeys } from './queries';
import { toEventsQueryError } from './types';
import type { EventDetail, EventsInRange, EventsQueryError } from './types';

/** Postgres "unique violation": the row is already there, which is what the user asked for. */
const ALREADY_GOING = '23505';

interface Snapshot {
  ranges: Array<[QueryKey, EventsInRange | undefined]>;
  detail: EventDetail | undefined;
  going: boolean | undefined;
}

interface Change {
  going: boolean;
  snapshot: Snapshot;
}

function bump(count: number, going: boolean): number {
  return Math.max(0, count + (going ? 1 : -1));
}

/** The range with one event's count and the viewer's going marker moved to `going`. */
function withGoing(range: EventsInRange, eventId: string, going: boolean): EventsInRange {
  if (!range.events.some((event) => event.id === eventId)) return range;
  const others = range.goingIds.filter((id) => id !== eventId);
  return {
    events: range.events.map((event) =>
      event.id === eventId ? { ...event, going_count: bump(event.going_count, going) } : event,
    ),
    goingIds: going ? [...others, eventId] : others,
  };
}

function applyGoing(queryClient: QueryClient, userId: string, eventId: string, going: boolean) {
  queryClient.setQueriesData<EventsInRange>({ queryKey: queryKeys.ranges(userId) }, (range) =>
    range ? withGoing(range, eventId, going) : range,
  );
  queryClient.setQueryData<EventDetail>(queryKeys.detail(eventId), (event) =>
    event ? { ...event, going_count: bump(event.going_count, going) } : event,
  );
  queryClient.setQueryData<boolean>(queryKeys.going(userId, eventId), going);
}

/**
 * Marks the signed-in user as going to, or not going to, one event. The change shows at once in
 * the dialog and in every calendar range already loaded, and rolls back if the write fails.
 * One request at a time: taps while it is in flight are ignored, so the final state is the one
 * the last accepted tap asked for.
 */
export function useToggleGoing(eventId: string) {
  const client = useSupabase();
  const queryClient = useQueryClient();
  const session = useSession();
  const userId = session.status === 'signed-in' ? session.user.id : null;
  const inFlight = useRef(false);

  const mutation = useMutation<undefined, EventsQueryError, Change>({
    // Run the write even while offline so it fails at once with the standard inline error,
    // instead of waiting for a connection. There is no offline write queue.
    networkMode: 'always',
    mutationFn: async ({ going }) => {
      if (userId === null) throw toEventsQueryError(new Error('Not signed in'));
      if (going) {
        const { error } = await client.from('rsvps').insert({ event_id: eventId, user_id: userId });
        if (error && error.code !== ALREADY_GOING) throw toEventsQueryError(error);
      } else {
        const { error } = await client
          .from('rsvps')
          .delete()
          .eq('event_id', eventId)
          .eq('user_id', userId);
        if (error) throw toEventsQueryError(error);
      }
      return undefined;
    },
    onError: (_error, { snapshot }) => {
      if (userId === null) return;
      for (const [key, data] of snapshot.ranges) queryClient.setQueryData(key, data);
      queryClient.setQueryData(queryKeys.detail(eventId), snapshot.detail);
      queryClient.setQueryData(queryKeys.going(userId, eventId), snapshot.going);
    },
    onSettled: () => {
      inFlight.current = false;
      // Other people's RSVPs also move the count: have the next visit or focus fetch the truth.
      void queryClient.invalidateQueries({ queryKey: queryKeys.all, refetchType: 'none' });
    },
  });

  return {
    /**
     * Sets the RSVP to `going`. The caches change before this returns. Does nothing while signed
     * out or while another change is saving.
     */
    setGoing: (going: boolean) => {
      if (userId === null || inFlight.current) return;
      inFlight.current = true;
      // A fetch that lands after the optimistic write would put the old numbers back.
      void queryClient.cancelQueries({ queryKey: queryKeys.all });
      const snapshot: Snapshot = {
        ranges: queryClient
          .getQueriesData<EventsInRange>({ queryKey: queryKeys.ranges(userId) })
          .map(([key, data]) => [key, data]),
        detail: queryClient.getQueryData<EventDetail>(queryKeys.detail(eventId)),
        going: queryClient.getQueryData<boolean>(queryKeys.going(userId, eventId)),
      };
      applyGoing(queryClient, userId, eventId, going);
      mutation.mutate({ going, snapshot });
    },
    isError: mutation.isError,
  };
}
