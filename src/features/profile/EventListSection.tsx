import { useId, useMemo } from 'react';
import { EmptyState, ErrorState } from '../../components/ui';
import { formatDayLabel, groupEventsByDay } from '../../lib/dates';
import { AgendaList, AgendaSkeleton } from '../calendar';
import type { EventListItem } from '../events';

interface EventListSectionProps {
  heading: string;
  /** What to say when the list is empty, e.g. "You haven't marked any upcoming events". */
  emptyMessage: string;
  errorMessage: string;
  events: readonly EventListItem[] | undefined;
  isError: boolean;
  onRetry: () => void;
  /** Ids shown with the going marker. */
  goingIds: ReadonlySet<string>;
  now: Date;
}

/** One profile list: a heading, then loading, empty, error, or the events grouped by day. */
export function EventListSection({
  heading,
  emptyMessage,
  errorMessage,
  events,
  isError,
  onRetry,
  goingIds,
  now,
}: EventListSectionProps) {
  const headingId = useId();
  const days = useMemo(() => [...groupEventsByDay(events ?? [])], [events]);

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-4">
      <h2 id={headingId} className="text-section font-semibold text-balance">
        {heading}
      </h2>
      {isError ? (
        <ErrorState message={errorMessage} onRetry={onRetry} />
      ) : events === undefined ? (
        <AgendaSkeleton />
      ) : events.length === 0 ? (
        <EmptyState message={emptyMessage} />
      ) : (
        <div className="flex flex-col gap-6">
          {days.map(([dayKey, dayEvents]) => (
            <div key={dayKey} className="flex flex-col gap-2">
              <h3 className="text-body font-semibold">{formatDayLabel(dayKey)}</h3>
              <AgendaList events={dayEvents} goingIds={goingIds} now={now} />
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
