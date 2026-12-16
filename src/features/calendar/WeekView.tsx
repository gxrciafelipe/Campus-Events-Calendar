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
      <div className="mx-auto w-full max-w-7xl px-4">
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
    <div className="mx-auto w-full max-w-7xl px-4">
      {/* 7 columns on ≥1024px, 1 column stacked below */}
      <div className="grid gap-6 md:gap-4 lg:grid-cols-7">
        {days.map((dayKey) => {
          const events = eventsByDay.get(dayKey) ?? [];
          const today = isTodayKey(dayKey, now);

          return (
            <div key={dayKey} className="flex flex-col gap-3">
              {/* Day heading */}
              <div className="flex flex-col gap-1">
                <div className="flex items-baseline gap-2">
                  <h2 className="font-semibold text-body">{formatWeekdayShort(dayKey)}</h2>
                  <span
                    className={`text-body ${
                      today
                        ? 'flex h-6 w-6 items-center justify-center rounded-full bg-primary text-white font-semibold'
                        : 'text-text'
                    }`}
                  >
                    {dayOfMonth(dayKey)}
                  </span>
                </div>
              </div>

              {/* Events or empty state */}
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
