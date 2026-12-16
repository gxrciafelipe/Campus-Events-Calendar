import { useMemo, useState } from 'react';
import { useParams, useSearchParams } from 'react-router';
import { EmptyState, ErrorState } from '../../components/ui';
import {
  formatLongDate,
  formatMonthTitle,
  groupEventsByDay,
  isTodayKey,
  isValidDayKey,
  monthGrid,
  parseMonthParam,
} from '../../lib/dates';
import type { DayKey } from '../../lib/dates';
import { useMediaQuery } from '../../lib/useMediaQuery';
import { useEventsInRange } from '../events';
import { AgendaList } from './AgendaList';
import { eventsErrorMessage } from './eventsErrorMessage';
import { MonthGrid } from './MonthGrid';
import { MonthSkeleton } from './MonthSkeleton';

const WIDE_SCREEN = '(min-width: 768px)';
const SELECTED_DAY_PARAM = 'day';

export function MonthView() {
  const { ym } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const [now] = useState(() => new Date());
  const wide = useMediaQuery(WIDE_SCREEN);

  const monthKey = parseMonthParam(ym, now);
  const grid = useMemo(() => monthGrid(monthKey), [monthKey]);
  const query = useEventsInRange(grid.range);

  const eventsByDay = useMemo(() => groupEventsByDay(query.data?.events ?? []), [query.data]);
  const goingIds = useMemo(() => new Set(query.data?.goingIds ?? []), [query.data]);

  const gridDays = grid.weeks.flat();
  const dayParam = searchParams.get(SELECTED_DAY_PARAM);
  const chosenKey =
    isValidDayKey(dayParam) && gridDays.some((day) => day.key === dayParam) ? dayParam : null;
  // Narrow screens always list a day: the chosen one, else today when it is in this month.
  const todayInMonth = gridDays.find((day) => day.inMonth && isTodayKey(day.key, now))?.key ?? null;
  const selectedKey = chosenKey ?? (wide ? null : todayInMonth);

  function select(dayKey: DayKey) {
    setSearchParams({ [SELECTED_DAY_PARAM]: dayKey }, { replace: true });
  }

  const monthIsEmpty =
    query.data !== undefined && !gridDays.some((day) => day.inMonth && eventsByDay.has(day.key));

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-4">
      <h1 className="text-section font-semibold md:text-month">{formatMonthTitle(monthKey)}</h1>
      {query.data ? (
        <>
          <MonthGrid
            grid={grid}
            eventsByDay={eventsByDay}
            goingIds={goingIds}
            now={now}
            selectedKey={selectedKey}
            compact={!wide}
            onSelect={select}
          />
          {monthIsEmpty ? <EmptyState message="No events this month" /> : null}
          {!wide && selectedKey !== null ? (
            <section aria-labelledby="selected-day-heading" className="mt-6 flex flex-col gap-2">
              <h2 id="selected-day-heading" className="text-section font-semibold">
                {formatLongDate(selectedKey)}
              </h2>
              <AgendaList
                events={eventsByDay.get(selectedKey) ?? []}
                goingIds={goingIds}
                now={now}
              />
            </section>
          ) : null}
        </>
      ) : query.isError ? (
        <ErrorState
          message={eventsErrorMessage(query.error)}
          onRetry={() => {
            void query.refetch();
          }}
        />
      ) : (
        <MonthSkeleton weeks={grid.weeks.length} />
      )}
    </div>
  );
}
