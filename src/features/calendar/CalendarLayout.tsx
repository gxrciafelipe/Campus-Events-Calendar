import { useState } from 'react';
import { matchPath, Navigate, Outlet, Route, Routes, useLocation, useNavigate } from 'react-router';
import { toMonthKey } from '../../lib/dates';
import { useEvent } from '../events';
import { CalendarNav } from './CalendarNav';
import { DayView } from './DayView';
import { MonthView } from './MonthView';
import { WeekView } from './WeekView';
import { calendarPath, currentMonthPath, parseCalendarPath } from './useCalendarRoute';

const EVENT_PATH = '/event/:id';

/** What the event route's element gets from the layout. */
export interface CalendarOutletContext {
  /** Leaves the event: one step back when the calendar was open behind it, else to that calendar. */
  closeEvent: () => void;
}

/**
 * Wraps the month, week, day and event routes: the navigation row, then the view. The views are
 * rendered here, from a location of their own, so that `/event/:id` keeps the calendar mounted
 * behind the dialog instead of replacing it. Invalid dates go to the current month.
 */
export function CalendarLayout() {
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const eventId = matchPath(EVENT_PATH, pathname)?.params.id;
  const onEvent = eventId !== undefined;

  // The calendar the user came from, kept while the event route is open.
  const [remembered, setRemembered] = useState<string | null>(null);
  const here = `${pathname}${search}`;
  if (!onEvent && parseCalendarPath(pathname) !== null && here !== remembered) {
    setRemembered(here);
  }

  // Opened directly: the month the event is in, or the current month if it cannot be loaded.
  const event = useEvent(eventId);
  let background: string | null = here;
  if (onEvent) {
    background = remembered;
    if (background === null && event.data) {
      background = calendarPath({
        view: 'month',
        key: toMonthKey(new Date(event.data.starts_at)),
      });
    }
    if (background === null && event.isError) background = currentMonthPath(new Date());
  }

  const backgroundPath = background === null ? null : (background.split('?')[0] ?? null);
  const location = backgroundPath === null ? null : parseCalendarPath(backgroundPath);

  if (!onEvent && location === null) return <Navigate to={currentMonthPath(new Date())} replace />;

  const context: CalendarOutletContext = {
    closeEvent: () => {
      if (remembered !== null) void navigate(-1);
      else void navigate(background ?? currentMonthPath(new Date()), { replace: true });
    },
  };

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-4">
      {background !== null && location !== null ? (
        <>
          <CalendarNav location={location} />
          <Routes location={background}>
            <Route path="/month/:ym" element={<MonthView />} />
            <Route path="/week/:ymd" element={<WeekView />} />
            <Route path="/day/:ymd" element={<DayView />} />
          </Routes>
        </>
      ) : null}
      <Outlet context={context} />
    </div>
  );
}

/** `/` shows the current month. */
export function CurrentMonthRedirect() {
  return <Navigate to={currentMonthPath(new Date())} replace />;
}
