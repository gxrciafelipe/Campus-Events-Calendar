import type { EventsQueryError } from './types';

/** What to tell the user when a single event fails to load (not-found has its own wording). */
export function eventErrorMessage(error: EventsQueryError): string {
  switch (error.kind) {
    case 'network':
      return "Couldn't load this event. Check your connection and try again.";
    case 'permission':
      return "You don't have access to this event.";
    default:
      return "Couldn't load this event.";
  }
}
