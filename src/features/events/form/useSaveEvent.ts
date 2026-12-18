import { useMutation, useQueryClient } from '@tanstack/react-query';
import { eventFlyerFolder, removeFlyerFolder } from '../../../lib/flyers';
import { useSupabase } from '../../auth';
import { queryKeys } from '../queries';
import { toEventsQueryError } from '../types';
import type { EventsQueryError } from '../types';
import { saveEvent } from './saveEvent';
import type { SaveEventError, SaveEventInput } from './saveEvent';

/** Marks every cached event stale: lists, details and host pickers may all have changed. */
export function useRefreshEvents() {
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

export interface DeletedEvent {
  /** False when the event is gone but some of its flyer files could not be removed. */
  flyersRemoved: boolean;
}

interface EventFlyers {
  id: string;
  organizationId: string;
}

/**
 * Permanently deletes the event; the database cascades to its hosts and going marks. Its flyer
 * files go only after that succeeded, so a refused delete never costs the event its flyer. If the
 * files cannot be removed the event stays deleted and `flyersRemoved` is false.
 *
 * The lists refresh only once the files are gone. Until then the page showing the event stays put,
 * so the person can still see the message and try again.
 */
export function useDeleteEvent() {
  const client = useSupabase();
  const refresh = useRefreshEvents();

  return useMutation<DeletedEvent, EventsQueryError, EventFlyers>({
    mutationFn: async ({ id, organizationId }) => {
      const { error } = await client.from('events').delete().eq('id', id);
      if (error) throw toEventsQueryError(error);
      try {
        await removeFlyerFolder(client, eventFlyerFolder(organizationId, id));
        return { flyersRemoved: true };
      } catch {
        return { flyersRemoved: false };
      }
    },
    onSuccess: ({ flyersRemoved }) => (flyersRemoved ? refresh() : undefined),
  });
}

/** Tries again to remove the files of an event that is already deleted. The caller refreshes the lists. */
export function useRemoveEventFlyers() {
  const client = useSupabase();

  return useMutation<undefined, Error, EventFlyers>({
    mutationFn: async ({ id, organizationId }) => {
      await removeFlyerFolder(client, eventFlyerFolder(organizationId, id));
      return undefined;
    },
  });
}
