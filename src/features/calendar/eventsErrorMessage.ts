import type { EventsQueryError } from '../events';

/** What to tell the user when an events query fails. */
export function eventsErrorMessage(error: EventsQueryError): string {
  switch (error.kind) {
    case 'network':
      return "Couldn't load events. Check your connection and try again.";
    case 'permission':
      return "You don't have access to these events.";
    default:
      return "Couldn't load events.";
  }
}
