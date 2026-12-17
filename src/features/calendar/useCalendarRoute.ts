import { useMemo } from 'react';
import { useLocation, useSearchParams } from 'react-router';
import {
  addDays,
  addMonths,
  dayRange,
  formatLongDate,
  formatMonthTitle,
  formatWeekTitle,
  isValidDayKey,
  isValidMonthKey,
  monthGrid,
  toDayKey,
  toMonthKey,
  weekRange,
} from '../../lib/dates';
import type { DayKey, InstantRange, MonthKey } from '../../lib/dates';

/**
 * The URL is the only calendar state: `/month/yyyy-mm`, `/week/yyyy-mm-dd` and `/day/yyyy-mm-dd`.
 * Everything below is pure: it turns a location into the next location. Hooks and components only
 * read the URL and call `navigate` with what these functions return.
 */

export type CalendarView = 'month' | 'week' | 'day';
export type Direction = 'previous' | 'next';

export const CALENDAR_VIEWS: readonly CalendarView[] = ['month', 'week', 'day'];

/** Query parameter that carries the selected day in the month view. */
export const SELECTED_DAY_PARAM = 'day';

/** Where the calendar is: a view and the key it shows (a month key for month, a day key otherwise). */
export type CalendarLocation =
  { view: 'month'; key: MonthKey } | { view: 'week'; key: DayKey } | { view: 'day'; key: DayKey };

const CALENDAR_PATH_PATTERN = /^\/(month|week|day)\/([^/]+)\/?$/;

/** The calendar location a pathname names, or null when it is not one or its date is invalid. */
export function parseCalendarPath(pathname: string): CalendarLocation | null {
  const match = CALENDAR_PATH_PATTERN.exec(pathname);
  if (!match) return null;
  const [, view, key] = match;
  if (key === undefined) return null;
  if (view === 'month') return isValidMonthKey(key) ? { view, key } : null;
  if (view === 'week' || view === 'day') return isValidDayKey(key) ? { view, key } : null;
  return null;
}

export function calendarPath(location: CalendarLocation): string {
  return `/${location.view}/${location.key}`;
}

/** The month view for the campus month `now` falls in. Where `/` and invalid URLs go. */
export function currentMonthPath(now: Date): string {
  return calendarPath({ view: 'month', key: toMonthKey(now) });
}

/**
 * The day the user is looking at. Week and day views carry it in the URL. In the month view it
 * is the selected day, else today when today is in that month, else the first of the month.
 */
export function focusedDay(
  location: CalendarLocation,
  selectedDay: string | null,
  now: Date,
): DayKey {
  if (location.view !== 'month') return location.key;
  if (
    isValidDayKey(selectedDay) &&
    monthGrid(location.key)
      .weeks.flat()
      .some((day) => day.key === selectedDay)
  ) {
    return selectedDay;
  }
  const today = toDayKey(now);
  return toMonthKey(now) === location.key ? today : `${location.key}-01`;
}

/** The same moment in another view. */
export function switchView(
  location: CalendarLocation,
  target: CalendarView,
  selectedDay: string | null,
  now: Date,
): CalendarLocation {
  if (location.view === target) return location;
  const day = focusedDay(location, selectedDay, now);
  return target === 'month' ? { view: 'month', key: day.slice(0, 7) } : { view: target, key: day };
}

/** The adjacent month, week or day. */
export function step(location: CalendarLocation, direction: Direction): CalendarLocation {
  const sign = direction === 'next' ? 1 : -1;
  switch (location.view) {
    case 'month':
      return { view: 'month', key: addMonths(location.key, sign) };
    case 'week':
      return { view: 'week', key: addDays(location.key, 7 * sign) };
    case 'day':
      return { view: 'day', key: addDays(location.key, sign) };
  }
}

/** The month, week or day that contains today, in the current view. */
export function today(view: CalendarView, now: Date): CalendarLocation {
  return view === 'month' ? { view: 'month', key: toMonthKey(now) } : { view, key: toDayKey(now) };
}

/** The instants a location's view queries. */
export function rangeOf(location: CalendarLocation): InstantRange {
  switch (location.view) {
    case 'month':
      return monthGrid(location.key).range;
    case 'week':
      return weekRange(location.key);
    case 'day':
      return dayRange(location.key);
  }
}

/** The ranges of the previous and next steps, worth fetching before the user gets there. */
export function neighborRanges(location: CalendarLocation): InstantRange[] {
  return [rangeOf(step(location, 'previous')), rangeOf(step(location, 'next'))];
}

/** "March 2026", "March 8 – 14, 2026" or "Tuesday, March 10, 2026". */
export function calendarTitle(location: CalendarLocation): string {
  switch (location.view) {
    case 'month':
      return formatMonthTitle(location.key);
    case 'week':
      return formatWeekTitle(location.key);
    case 'day':
      return formatLongDate(location.key);
  }
}

/** "Previous month", "Next week", ... */
export function stepLabel(view: CalendarView, direction: Direction): string {
  return `${direction === 'next' ? 'Next' : 'Previous'} ${view}`;
}

export const VIEW_LABELS: Record<CalendarView, string> = {
  month: 'Month',
  week: 'Week',
  day: 'Day',
};

/** The calendar location in the URL (null when the URL is not a valid one) and the month view's selected day. */
export function useCalendarRoute() {
  const { pathname } = useLocation();
  const [searchParams] = useSearchParams();
  const selectedDay = searchParams.get(SELECTED_DAY_PARAM);
  const location = useMemo(() => parseCalendarPath(pathname), [pathname]);
  return { location, selectedDay };
}
