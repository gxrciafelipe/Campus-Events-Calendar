import { useQuery } from '@tanstack/react-query';
import { EventsQueryError, toEventsQueryError } from '../events';
import { useSupabase } from '../auth';
import { orgsKeys } from './queries';
import type { Attendee } from './types';

/**
 * Who is going to the event, oldest RSVP first. The database function answers only for people who
 * can manage the event: anyone else gets no rows, or a permission error, never a name.
 */
export function useEventAttendees(eventId: string) {
  const client = useSupabase();

  return useQuery<Attendee[], EventsQueryError>({
    queryKey: orgsKeys.attendees(eventId),
    enabled: eventId !== '',
    // Only dropped connections are worth a retry; a permission answer will not change.
    retry: (failureCount, error) =>
      error instanceof EventsQueryError && error.kind === 'network' && failureCount < 1,
    queryFn: async () => {
      const { data, error } = await client.rpc('event_attendees', { event_id: eventId });
      if (error) throw toEventsQueryError(error);
      return data;
    },
  });
}
