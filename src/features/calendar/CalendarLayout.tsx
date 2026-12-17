import { Navigate, Outlet } from 'react-router';
import { CalendarNav } from './CalendarNav';
import { currentMonthPath, useCalendarRoute } from './useCalendarRoute';

/** Wraps the month, week and day routes: the navigation row, then the view. Invalid dates go to the current month. */
export function CalendarLayout() {
  const { location } = useCalendarRoute();

  if (location === null) return <Navigate to={currentMonthPath(new Date())} replace />;

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-4">
      <CalendarNav location={location} />
      <Outlet />
    </div>
  );
}

/** `/` shows the current month. */
export function CurrentMonthRedirect() {
  return <Navigate to={currentMonthPath(new Date())} replace />;
}
