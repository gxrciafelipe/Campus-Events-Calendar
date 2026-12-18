import { useId, useMemo } from 'react';
import { EmptyState, ErrorState } from '../../components/ui';
import { formatDayLabel, groupEventsByDay } from '../../lib/dates';
import { AgendaList, AgendaSkeleton } from '../calendar';
import type { EventListItem } from '../events';

interface AttendedSectionProps {
  /** Verified events, newest first. `undefined` while loading. */
  events: readonly EventListItem[] | undefined;
  isError: boolean;
  onRetry: () => void;
  now: Date;
}

const NO_GOING: ReadonlySet<string> = new Set();

/** Events a host checked the user in to: a total, then the events newest first. */
export function AttendedSection({ events, isError, onRetry, now }: AttendedSectionProps) {
  const headingId = useId();
  const days = useMemo(
    () =>
      [...groupEventsByDay(events ?? [])]
        .sort(([a], [b]) => b.localeCompare(a))
        .map(([dayKey, dayEvents]) => [dayKey, [...dayEvents].reverse()] as const),
    [events],
  );

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-4">
      <h2 id={headingId} className="text-section font-semibold text-balance">
        Attended
      </h2>
      {isError ? (
        <ErrorState message="Couldn't load the events you attended." onRetry={onRetry} />
      ) : events === undefined ? (
        <AgendaSkeleton />
      ) : events.length === 0 ? (
        <EmptyState message="Events a host checked you in to will show up here" />
      ) : (
        <>
          <p className="text-secondary text-text-muted">
            {events.length} {events.length === 1 ? 'event' : 'events'} attended
          </p>
          <div className="flex flex-col gap-6">
            {days.map(([dayKey, dayEvents]) => (
              <div key={dayKey} className="flex flex-col gap-2">
                <h3 className="text-body font-semibold">{formatDayLabel(dayKey)}</h3>
                <AgendaList events={dayEvents} goingIds={NO_GOING} now={now} />
              </div>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
