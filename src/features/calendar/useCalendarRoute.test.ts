import { describe, expect, it } from 'vitest';
import {
  calendarPath,
  calendarTitle,
  currentMonthPath,
  focusedDay,
  neighborRanges,
  parseCalendarPath,
  step,
  stepLabel,
  switchView,
  today,
} from './useCalendarRoute';
import type { CalendarLocation } from './useCalendarRoute';

// Sunday, March 15, 2026, noon in the campus zone.
const NOW = new Date('2026-03-15T16:00:00Z');

const month = (key: string): CalendarLocation => ({ view: 'month', key });
const week = (key: string): CalendarLocation => ({ view: 'week', key });
const day = (key: string): CalendarLocation => ({ view: 'day', key });

describe('parseCalendarPath', () => {
  it.each([
    ['/month/2026-03', month('2026-03')],
    ['/week/2026-03-10', week('2026-03-10')],
    ['/day/2026-03-10', day('2026-03-10')],
    ['/day/2026-03-10/', day('2026-03-10')],
  ])('parses %s', (path, expected) => {
    expect(parseCalendarPath(path)).toEqual(expected);
  });

  it.each([
    '/',
    '/month',
    '/month/not-a-month',
    '/month/2026-13',
    '/month/2026-03-10',
    '/week/2026-03',
    '/week/2026-02-30',
    '/day/garbage',
    '/year/2026',
    '/month/2026-03/extra',
  ])('rejects %s', (path) => {
    expect(parseCalendarPath(path)).toBeNull();
  });
});

describe('transitions', () => {
  it('builds the current month path', () => {
    expect(currentMonthPath(NOW)).toBe('/month/2026-03');
  });

  it.each([
    // [from, selected day, target, expected path]
    [month('2026-03'), '2026-03-10', 'week', '/week/2026-03-10'],
    [month('2026-03'), '2026-03-10', 'day', '/day/2026-03-10'],
    [month('2026-03'), null, 'week', '/week/2026-03-15'], // today is in the month
    [month('2026-04'), null, 'week', '/week/2026-04-01'], // today is not: first of the month
    [month('2026-03'), '2026-04-02', 'day', '/day/2026-04-02'], // trailing grid day
    [month('2026-03'), '2026-07-01', 'day', '/day/2026-03-15'], // selection outside the grid is ignored
    [week('2026-03-10'), null, 'month', '/month/2026-03'],
    [week('2026-03-10'), null, 'day', '/day/2026-03-10'],
    [week('2026-03-31'), null, 'month', '/month/2026-03'],
    [day('2026-04-02'), null, 'month', '/month/2026-04'],
    [day('2026-04-02'), null, 'week', '/week/2026-04-02'],
  ] as const)('switches %j (selected %s) to %s: %s', (from, selected, target, expected) => {
    expect(calendarPath(switchView(from, target, selected, NOW))).toBe(expected);
  });

  it('stays put when switching to the current view', () => {
    const here = week('2026-03-10');
    expect(switchView(here, 'week', null, NOW)).toBe(here);
  });

  it.each([
    [month('2026-03'), 'previous', '/month/2026-02'],
    [month('2026-12'), 'next', '/month/2027-01'],
    [week('2026-03-10'), 'previous', '/week/2026-03-03'],
    [week('2026-12-30'), 'next', '/week/2027-01-06'],
    [day('2026-03-01'), 'previous', '/day/2026-02-28'],
    [day('2026-12-31'), 'next', '/day/2027-01-01'],
  ] as const)('steps %j %s to %s', (from, direction, expected) => {
    expect(calendarPath(step(from, direction))).toBe(expected);
  });

  it.each([
    [month('2025-01'), '/month/2026-03'],
    [week('2025-01-08'), '/week/2026-03-15'],
    [day('2025-01-08'), '/day/2026-03-15'],
  ] as const)('Today from %j goes to %s', (from, expected) => {
    expect(calendarPath(today(from.view, NOW))).toBe(expected);
  });

  it('focuses today, the first of the month, or the selected day in the month view', () => {
    expect(focusedDay(month('2026-03'), null, NOW)).toBe('2026-03-15');
    expect(focusedDay(month('2026-05'), null, NOW)).toBe('2026-05-01');
    expect(focusedDay(month('2026-03'), '2026-03-02', NOW)).toBe('2026-03-02');
    expect(focusedDay(month('2026-03'), 'garbage', NOW)).toBe('2026-03-15');
  });
});

describe('titles and labels', () => {
  it.each([
    [month('2026-03'), 'March 2026'],
    [week('2026-03-10'), 'March 8 – 14, 2026'],
    [week('2026-03-31'), 'March 29 – April 4, 2026'],
    [day('2026-03-10'), 'Tuesday, March 10, 2026'],
  ] as const)('titles %j as %s', (location, expected) => {
    expect(calendarTitle(location)).toBe(expected);
  });

  it.each([
    ['month', 'previous', 'Previous month'],
    ['month', 'next', 'Next month'],
    ['week', 'previous', 'Previous week'],
    ['week', 'next', 'Next week'],
    ['day', 'previous', 'Previous day'],
    ['day', 'next', 'Next day'],
  ] as const)('names the %s %s button "%s"', (view, direction, expected) => {
    expect(stepLabel(view, direction)).toBe(expected);
  });
});

describe('neighborRanges', () => {
  it('returns the previous and next day for the day view', () => {
    const [previous, next] = neighborRanges(day('2026-03-10'));
    expect(previous?.end.getTime()).toBeLessThanOrEqual(next?.start.getTime() ?? 0);
    expect(previous?.start.toISOString()).toBe('2026-03-09T04:00:00.000Z');
    expect(next?.start.toISOString()).toBe('2026-03-11T04:00:00.000Z');
  });

  it('returns adjacent weeks for the week view', () => {
    const [previous, next] = neighborRanges(week('2026-03-10'));
    expect(previous?.start.toISOString()).toBe('2026-03-01T05:00:00.000Z');
    expect(next?.start.toISOString()).toBe('2026-03-15T04:00:00.000Z');
  });

  it('returns the grids of the adjacent months for the month view', () => {
    const ranges = neighborRanges(month('2026-03'));
    expect(ranges).toHaveLength(2);
    // February 2026's grid starts on Sunday Feb 1; April's on Sunday Mar 29.
    expect(ranges[0]?.start.toISOString()).toBe('2026-02-01T05:00:00.000Z');
    expect(ranges[1]?.start.toISOString()).toBe('2026-03-29T04:00:00.000Z');
  });
});
