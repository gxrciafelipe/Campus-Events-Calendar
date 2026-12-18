import type { Attendee } from './types';

/** Lowercase, trimmed and without accents, so "jose" finds "José". */
function normalize(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase().trim();
}

/** The attendees whose name contains `query`, in the order given. An empty query keeps everyone. */
export function filterAttendees(attendees: readonly Attendee[], query: string): Attendee[] {
  const needle = normalize(query);
  if (needle === '') return [...attendees];
  return attendees.filter((attendee) => normalize(attendee.display_name).includes(needle));
}
