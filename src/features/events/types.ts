import type { Tables } from '../../lib/database.types';

export type EventRow = Tables<'events'>;

/** Only the fields calendar lists need. Keep in step with `LIST_COLUMNS` in `queries.ts`. */
export type EventListItem = Pick<
  EventRow,
  'id' | 'title' | 'starts_at' | 'ends_at' | 'status' | 'going_count' | 'location'
> & {
  organization: { label: string; color_key: string };
};

export interface EventHost {
  user_id: string;
  display_name: string;
}

/** The full event with its organization, category and hosts, for the event dialog. */
export type EventDetail = EventRow & {
  organization: Pick<
    Tables<'organizations'>,
    'id' | 'name' | 'label' | 'color_key' | 'is_archived'
  >;
  category: Pick<Tables<'categories'>, 'id' | 'slug' | 'name'>;
  hosts: EventHost[];
};

export interface EventsInRange {
  events: EventListItem[];
  /** Ids of events in this range the signed-in user is going to. Empty when signed out. */
  goingIds: string[];
}

export type EventsErrorKind = 'not-found' | 'permission' | 'network' | 'unknown';

/** Every failure from the events queries, so views can render a specific message. */
export class EventsQueryError extends Error {
  readonly kind: EventsErrorKind;

  constructor(kind: EventsErrorKind, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'EventsQueryError';
    this.kind = kind;
  }
}

interface ErrorLike {
  message?: unknown;
  code?: unknown;
}

/** Turns anything thrown or returned by Supabase into an `EventsQueryError`. */
export function toEventsQueryError(error: unknown): EventsQueryError {
  if (error instanceof EventsQueryError) return error;
  const { message, code }: ErrorLike = typeof error === 'object' && error !== null ? error : {};
  const text = typeof message === 'string' && message !== '' ? message : 'Unknown error';
  if (code === '42501') return new EventsQueryError('permission', text, { cause: error });
  if (code === 'PGRST116') return new EventsQueryError('not-found', text, { cause: error });
  if (/failed to fetch|network|load failed/i.test(text)) {
    return new EventsQueryError('network', text, { cause: error });
  }
  return new EventsQueryError('unknown', text, { cause: error });
}
