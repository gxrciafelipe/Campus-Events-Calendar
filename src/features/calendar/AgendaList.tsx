import type { EventListItem } from '../events';
import { EventRow } from './EventRow';

interface AgendaListProps {
  /** Already in start order, as `groupEventsByDay` returns them. */
  events: readonly EventListItem[];
  goingIds: ReadonlySet<string>;
  now: Date;
}

/** One day's events as rows, or a short note when there are none. */
export function AgendaList({ events, goingIds, now }: AgendaListProps) {
  if (events.length === 0) {
    return <p className="text-body text-text-muted">Nothing scheduled for this day</p>;
  }

  return (
    <ul className="flex flex-col">
      {events.map((event) => (
        <li key={event.id}>
          <EventRow
            event={event}
            going={goingIds.has(event.id)}
            past={new Date(event.ends_at) < now}
          />
        </li>
      ))}
    </ul>
  );
}
