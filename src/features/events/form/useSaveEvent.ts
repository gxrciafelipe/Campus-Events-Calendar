import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useSupabase } from '../../auth';
import { queryKeys } from '../queries';
import { toEventsQueryError } from '../types';
import type { EventsQueryError } from '../types';
import { saveEvent } from './saveEvent';
import type { SaveEventError, SaveEventInput } from './saveEvent';

/** Marks every cached event stale: lists, details and host pickers may all have changed. */
function useRefreshEvents() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: queryKeys.all });
}

/** Creates or edits an event with its hosts. See `saveEvent` for the order of the writes. */
export function useSaveEvent() {
  const client = useSupabase();
  const refresh = useRefreshEvents();

  return useMutation<{ eventId: string }, SaveEventError, SaveEventInput>({
    mutationFn: (input) => saveEvent(client, input),
    // A save that stopped midway changed things too.
    onSettled: refresh,
  });
}

/** Marks the event cancelled. It stays on the calendar, struck through. */
export function useCancelEvent() {
  const client = useSupabase();
  const refresh = useRefreshEvents();

  return useMutation<undefined, EventsQueryError, { id: string }>({
    mutationFn: async ({ id }) => {
      const { error } = await client.from('events').update({ status: 'cancelled' }).eq('id', id);
      if (error) throw toEventsQueryError(error);
      return undefined;
    },
    onSuccess: refresh,
  });
}

/** Permanently deletes the event; the database cascades to its hosts and going marks. */
export function useDeleteEvent() {
  const client = useSupabase();
  const refresh = useRefreshEvents();

  return useMutation<undefined, EventsQueryError, { id: string }>({
    mutationFn: async ({ id }) => {
      const { error } = await client.from('events').delete().eq('id', id);
      if (error) throw toEventsQueryError(error);
      return undefined;
    },
    onSuccess: refresh,
  });
}
