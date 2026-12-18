import { useMutation } from '@tanstack/react-query';
import { useSupabase } from '../auth';
import { toEventsQueryError } from './types';
import type { EventsQueryError } from './types';

/** Postgres "unique violation": this person already has an open report about the event. */
const ALREADY_REPORTED = '23505';

/** `sent` for a new report; `already-reported` when the person's earlier one is still open. */
export type ReportOutcome = 'sent' | 'already-reported';

/**
 * Sends a report about one event as the signed-in user. The database fills in who sent it and
 * when, and nobody but the admin can read it back, so nothing is cached afterwards.
 */
export function useReportEvent(eventId: string) {
  const client = useSupabase();

  return useMutation<ReportOutcome, EventsQueryError, string>({
    // Fail at once while offline with the inline error, instead of waiting for a connection.
    networkMode: 'always',
    mutationFn: async (reason) => {
      const { error } = await client.from('event_reports').insert({ event_id: eventId, reason });
      if (error?.code === ALREADY_REPORTED) return 'already-reported';
      if (error) throw toEventsQueryError(error);
      return 'sent';
    },
  });
}
