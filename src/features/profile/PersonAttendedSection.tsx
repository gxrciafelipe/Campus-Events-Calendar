import { useId } from 'react';
import { Link } from 'react-router';
import { EmptyState, ErrorState } from '../../components/ui';
import { formatLongDate } from '../../lib/dates';
import { AgendaSkeleton } from '../calendar';
import type { PersonAttendedEvent } from './queries';

interface PersonAttendedSectionProps {
  name: string;
  /** Newest first. `undefined` while loading. */
  events: readonly PersonAttendedEvent[] | undefined;
  isError: boolean;
  onRetry: () => void;
}

/** The events another person shows as attended: a total, then each title and date. */
export function PersonAttendedSection({
  name,
  events,
  isError,
  onRetry,
}: PersonAttendedSectionProps) {
  const headingId = useId();

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-4">
      <h2 id={headingId} className="text-section font-semibold text-balance">
        Attended
      </h2>
      {isError ? (
        <ErrorState message={`Couldn't load the events ${name} attended.`} onRetry={onRetry} />
      ) : events === undefined ? (
        <AgendaSkeleton />
      ) : events.length === 0 ? (
        <EmptyState message={`${name} hasn't been checked in to any events yet`} />
      ) : (
        <>
          <p className="text-secondary text-text-muted tabular-nums">
            {events.length} {events.length === 1 ? 'event' : 'events'} attended
          </p>
          <ul className="flex flex-col gap-2">
            {events.map((event) => (
              <li key={event.event_id}>
                <Link
                  to={`/event/${event.event_id}`}
                  className="flex min-h-12 flex-col rounded-control py-2 text-text hover:bg-bg-subtle"
                >
                  <time
                    dateTime={event.starts_at}
                    className="text-secondary text-text-muted tabular-nums"
                  >
                    {formatLongDate(new Date(event.starts_at))}
                  </time>
                  <span className="line-clamp-2 text-body font-semibold text-balance">
                    {event.title}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
