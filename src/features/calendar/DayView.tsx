import { useMemo, useState } from 'react';
import { useParams } from 'react-router';
import { ErrorState } from '../../components/ui';
import { dayRange, formatLongDate, groupEventsByDay, parseDayParam } from '../../lib/dates';
import { useEventsInRange } from '../events';
import { AgendaList } from './AgendaList';
import { AgendaSkeleton } from './AgendaSkeleton';
import { eventsErrorMessage } from './eventsErrorMessage';

export function DayView() {
  const { ymd } = useParams();
  const [now] = useState(() => new Date());

  const dayKey = parseDayParam(ymd, now);
  const range = useMemo(() => dayRange(dayKey), [dayKey]);
  const query = useEventsInRange(range);

  const events = useMemo(
    () => groupEventsByDay(query.data?.events ?? []).get(dayKey) ?? [],
    [query.data, dayKey],
  );
  const goingIds = useMemo(() => new Set(query.data?.goingIds ?? []), [query.data]);

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
      <h1 className="text-section font-semibold text-balance">{formatLongDate(dayKey)}</h1>
      {query.data ? (
        <AgendaList events={events} goingIds={goingIds} now={now} />
      ) : query.isError ? (
        <ErrorState
          message={eventsErrorMessage(query.error)}
          onRetry={() => {
            void query.refetch();
          }}
        />
      ) : (
        <AgendaSkeleton />
      )}
    </div>
  );
}
