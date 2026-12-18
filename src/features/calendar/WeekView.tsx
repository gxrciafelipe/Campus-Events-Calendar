import { useMemo, useState } from 'react';
import { useParams } from 'react-router';
import { ErrorState } from '../../components/ui';
import {
  dayOfMonth,
  formatWeekdayShort,
  groupEventsByDay,
  isTodayKey,
  parseDayParam,
  weekDays,
  weekRange,
} from '../../lib/dates';
import { useEventsInRange } from '../events';
import { AgendaList } from './AgendaList';
import { AgendaSkeleton } from './AgendaSkeleton';
import { eventsErrorMessage } from './eventsErrorMessage';

export function WeekView() {
  const { ymd } = useParams();
  const [now] = useState(() => new Date());

  const dayKey = parseDayParam(ymd, now);
  const days = useMemo(() => weekDays(dayKey), [dayKey]);
  const range = useMemo(() => weekRange(dayKey), [dayKey]);
  const query = useEventsInRange(range);

  const eventsByDay = useMemo(
    () => groupEventsByDay(query.data?.events ?? []),
    [query.data?.events],
  );
  const goingIds = useMemo(() => new Set(query.data?.goingIds ?? []), [query.data]);

  if (query.isError) {
    return (
      <div className="w-full">
        <ErrorState
          message={eventsErrorMessage(query.error)}
          onRetry={() => {
            void query.refetch();
          }}
        />
      </div>
    );
  }

  const isLoading = !query.data;

  return (
    <div className="w-full">
      {/* 7 columns on ≥1024px, 1 column stacked below */}
      <div className="grid gap-6 md:gap-4 lg:grid-cols-7">
        {days.map((dayKey) => {
          const events = eventsByDay.get(dayKey) ?? [];
          const today = isTodayKey(dayKey, now);

          return (
            <div key={dayKey} className="flex flex-col gap-3">
              <h2
                aria-current={today ? 'date' : undefined}
                className="flex items-center gap-2 text-body font-semibold"
              >
                {formatWeekdayShort(dayKey)}{' '}
                <span
                  className={[
                    'inline-flex h-6 min-w-6 items-center justify-center rounded-full tabular-nums',
                    today ? 'bg-primary font-medium text-on-primary' : 'font-normal text-text',
                  ].join(' ')}
                >
                  {dayOfMonth(dayKey)}
                </span>
              </h2>

              {isLoading ? (
                <AgendaSkeleton />
              ) : events.length === 0 ? (
                <p className="text-body text-text-muted">No events</p>
              ) : (
                <AgendaList events={events} goingIds={goingIds} now={now} />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
