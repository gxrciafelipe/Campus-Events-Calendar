import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  addDays,
  addMonths,
  buildDayParam,
  buildMonthParam,
  campusInstant,
  dayOfMonth,
  defaultEventTimes,
  dayRange,
  formatLongDate,
  formatDayLabel,
  formatMonthTitle,
  formatTime,
  formatTimeRange,
  formatWeekTitle,
  formatWeekdayShort,
  formatZoneName,
  groupEventsByDay,
  isSameDay,
  isToday,
  isTodayKey,
  isValidDayKey,
  isValidMonthKey,
  isValidTimeKey,
  monthGrid,
  oneHourLater,
  parseDayParam,
  parseMonthParam,
  startOfWeekKey,
  toDayKey,
  toMonthKey,
  toTimeKey,
  weekDays,
  weekRange,
} from './dates';

const iso = (value: Date) => value.toISOString();

describe('monthGrid', () => {
  // Months chosen so the first of the month lands on each weekday, plus February cases.
  it.each([
    ['2025-06', 'Sunday', '2025-06-01', '2025-07-05', 5],
    ['2025-09', 'Monday', '2025-08-31', '2025-10-04', 5],
    ['2025-04', 'Tuesday', '2025-03-30', '2025-05-03', 5],
    ['2025-01', 'Wednesday', '2024-12-29', '2025-02-01', 5],
    ['2025-05', 'Thursday', '2025-04-27', '2025-05-31', 5],
    ['2025-08', 'Friday', '2025-07-27', '2025-09-06', 6],
    ['2025-03', 'Saturday', '2025-02-23', '2025-04-05', 6],
    ['2026-02', 'Sunday, non-leap, exactly four weeks', '2026-02-01', '2026-02-28', 4],
    ['2025-02', 'Saturday, non-leap February', '2025-01-26', '2025-03-01', 5],
    ['2024-02', 'Thursday, leap February', '2024-01-28', '2024-03-02', 5],
  ])(
    '%s (%s) starts %s, ends %s, has %i weeks',
    (month, _label, firstCell, lastCell, weekCount) => {
      const grid = monthGrid(month);
      expect(grid.weeks).toHaveLength(weekCount);
      for (const week of grid.weeks) expect(week).toHaveLength(7);
      expect(grid.weeks[0]?.[0]?.key).toBe(firstCell);
      expect(grid.weeks.at(-1)?.[6]?.key).toBe(lastCell);
      expect(startOfWeekKey(firstCell)).toBe(firstCell);
    },
  );

  it.each([
    ['2024-02', 29],
    ['2025-02', 28],
    ['2100-02', 28],
    ['2025-04', 30],
    ['2025-12', 31],
  ])('%s has %i days flagged as in the month', (month, expected) => {
    const inMonth = monthGrid(month)
      .weeks.flat()
      .filter((day) => day.inMonth);
    expect(inMonth).toHaveLength(expected);
    expect(inMonth[0]?.key).toBe(`${month}-01`);
    expect(inMonth.at(-1)?.key).toBe(`${month}-${expected}`);
  });

  it('marks leading and trailing days as outside the month', () => {
    const grid = monthGrid('2025-03');
    expect(grid.weeks[0]?.[0]).toEqual({ key: '2025-02-23', inMonth: false });
    expect(grid.weeks[0]?.[6]).toEqual({ key: '2025-03-01', inMonth: true });
    expect(grid.weeks.at(-1)?.[6]).toEqual({ key: '2025-04-05', inMonth: false });
  });

  it('handles a December to January year boundary', () => {
    const grid = monthGrid('2025-12');
    expect(grid.weeks[0]?.[0]?.key).toBe('2025-11-30');
    expect(grid.weeks.at(-1)?.[6]?.key).toBe('2026-01-03');
  });

  it('returns query instants in UTC that cover the whole grid, across the spring DST change', () => {
    const { range } = monthGrid('2025-03');
    // Feb 23 00:00 EST (UTC-5) and Apr 6 00:00 EDT (UTC-4).
    expect(iso(range.start)).toBe('2025-02-23T05:00:00.000Z');
    expect(iso(range.end)).toBe('2025-04-06T04:00:00.000Z');
  });

  it('returns query instants across the fall DST change', () => {
    const { range } = monthGrid('2025-11');
    // Oct 26 00:00 EDT (UTC-4) and Dec 7 00:00 EST (UTC-5).
    expect(iso(range.start)).toBe('2025-10-26T04:00:00.000Z');
    expect(iso(range.end)).toBe('2025-12-07T05:00:00.000Z');
  });
});

describe('weekRange and weekDays', () => {
  it('starts on Sunday and lists seven days', () => {
    expect(weekDays('2025-03-12')).toEqual([
      '2025-03-09',
      '2025-03-10',
      '2025-03-11',
      '2025-03-12',
      '2025-03-13',
      '2025-03-14',
      '2025-03-15',
    ]);
  });

  it('keeps a Sunday in its own week', () => {
    expect(startOfWeekKey('2025-03-09')).toBe('2025-03-09');
    expect(startOfWeekKey('2025-03-08')).toBe('2025-03-02');
  });

  it('is 6 days 23 hours long across spring forward and 7 days 1 hour across fall back', () => {
    const spring = weekRange('2025-03-10');
    expect(iso(spring.start)).toBe('2025-03-09T05:00:00.000Z');
    expect(iso(spring.end)).toBe('2025-03-16T04:00:00.000Z');

    const fall = weekRange('2025-11-01');
    expect(iso(fall.start)).toBe('2025-10-26T04:00:00.000Z');
    expect(iso(fall.end)).toBe('2025-11-02T04:00:00.000Z');

    const fallSunday = weekRange('2025-11-02');
    expect(iso(fallSunday.start)).toBe('2025-11-02T04:00:00.000Z');
    expect(iso(fallSunday.end)).toBe('2025-11-09T05:00:00.000Z');
  });
});

describe('dayRange across daylight saving transitions in America/Detroit', () => {
  it.each([
    [
      'ordinary winter day',
      '2025-01-15',
      '2025-01-15T05:00:00.000Z',
      '2025-01-16T05:00:00.000Z',
      24,
    ],
    [
      'ordinary summer day',
      '2025-07-04',
      '2025-07-04T04:00:00.000Z',
      '2025-07-05T04:00:00.000Z',
      24,
    ],
    [
      'spring forward (23 hours)',
      '2025-03-09',
      '2025-03-09T05:00:00.000Z',
      '2025-03-10T04:00:00.000Z',
      23,
    ],
    [
      'fall back (25 hours)',
      '2025-11-02',
      '2025-11-02T04:00:00.000Z',
      '2025-11-03T05:00:00.000Z',
      25,
    ],
  ])('%s', (_label, key, start, end, hours) => {
    const range = dayRange(key);
    expect(iso(range.start)).toBe(start);
    expect(iso(range.end)).toBe(end);
    expect((range.end.getTime() - range.start.getTime()) / 3_600_000).toBe(hours);
  });

  it('puts the instant just before and at the end boundary on different days', () => {
    const { end } = dayRange('2025-03-09');
    expect(toDayKey(new Date(end.getTime() - 1))).toBe('2025-03-09');
    expect(toDayKey(end)).toBe('2025-03-10');
  });
});

describe('parsing and building route params', () => {
  const now = new Date('2025-03-20T15:00:00Z'); // March 20, 2025 in Detroit

  it.each([
    ['2025-03', '2025-03'],
    ['2024-02', '2024-02'],
    ['2025-12', '2025-12'],
  ])('keeps a valid month %s', (param, expected) => {
    expect(parseMonthParam(param, now)).toBe(expected);
  });

  it.each([
    undefined,
    null,
    '',
    'garbage',
    '2025-13',
    '2025-00',
    '2025-3',
    '25-03',
    '2025-03-15',
    ' 2025-03',
    '1800-01',
    '9999-01',
  ])('falls back to the current month for invalid month %j', (param) => {
    expect(parseMonthParam(param, now)).toBe('2025-03');
  });

  it.each(['2025-03-15', '2024-02-29', '2025-12-31'])('keeps a valid day %s', (param) => {
    expect(parseDayParam(param, now)).toBe(param);
  });

  it.each([
    undefined,
    null,
    '',
    'tomorrow',
    '2025-02-29', // not a leap year
    '2025-04-31',
    '2025-03-00',
    '2025-03-32',
    '2025-3-5',
    '2025-03',
    '2025-03-15T10:00',
    '0050-01-01',
  ])('falls back to today for invalid day %j', (param) => {
    expect(parseDayParam(param, now)).toBe('2025-03-20');
  });

  it('uses the campus date, not the UTC date, for the fallback', () => {
    // 02:00 UTC on Mar 21 is still 10 PM on Mar 20 in Detroit.
    expect(parseDayParam('nope', new Date('2025-03-21T02:00:00Z'))).toBe('2025-03-20');
    expect(parseMonthParam('nope', new Date('2025-04-01T02:00:00Z'))).toBe('2025-03');
  });

  it('builds params from keys and instants in the campus zone', () => {
    expect(buildMonthParam('2025-03-15')).toBe('2025-03');
    expect(buildMonthParam('2025-03')).toBe('2025-03');
    expect(buildMonthParam(new Date('2025-04-01T02:00:00Z'))).toBe('2025-03');
    expect(buildDayParam('2025-03-15')).toBe('2025-03-15');
    expect(buildDayParam(new Date('2025-03-21T02:00:00Z'))).toBe('2025-03-20');
  });

  it('validates keys', () => {
    expect(isValidDayKey('2024-02-29')).toBe(true);
    expect(isValidDayKey('2025-02-29')).toBe(false);
    expect(isValidMonthKey('2025-12')).toBe(true);
    expect(isValidMonthKey('2025-13')).toBe(false);
    expect(isValidMonthKey(undefined)).toBe(false);
  });
});

describe('day and month arithmetic', () => {
  it.each([
    ['2025-03-31', 1, '2025-04-01'],
    ['2025-03-01', -1, '2025-02-28'],
    ['2024-03-01', -1, '2024-02-29'],
    ['2025-12-31', 1, '2026-01-01'],
    ['2025-03-08', 2, '2025-03-10'], // across spring forward
    ['2025-11-01', 2, '2025-11-03'], // across fall back
  ])('addDays(%s, %i) = %s', (key, amount, expected) => {
    expect(addDays(key, amount)).toBe(expected);
  });

  it.each([
    ['2025-12', 1, '2026-01'],
    ['2026-01', -1, '2025-12'],
    ['2025-01', 12, '2026-01'],
    ['2025-03', -3, '2024-12'],
  ])('addMonths(%s, %i) = %s', (month, amount, expected) => {
    expect(addMonths(month, amount)).toBe(expected);
  });
});

describe('formatting', () => {
  it.each([
    ['2025-07-04T23:30:00Z', '7:30 PM'], // EDT
    ['2025-01-15T00:30:00Z', '7:30 PM'], // EST, previous UTC day
    ['2025-03-08T05:00:00Z', '12:00 AM'],
    ['2025-03-08T17:00:00Z', '12:00 PM'],
    ['2025-03-08T17:05:00Z', '12:05 PM'],
    ['2025-07-04T11:05:00Z', '7:05 AM'],
  ])('formatTime(%s) = %s', (value, expected) => {
    expect(formatTime(new Date(value))).toBe(expected);
  });

  it('formats a time range on one day', () => {
    expect(
      formatTimeRange(new Date('2025-07-04T23:30:00Z'), new Date('2025-07-05T01:00:00Z')),
    ).toBe('7:30 PM – 9:00 PM');
  });

  it('names the end day when a range crosses midnight', () => {
    expect(
      formatTimeRange(new Date('2025-03-08T03:00:00Z'), new Date('2025-03-08T08:00:00Z')),
    ).toBe('10:00 PM – Sat 3:00 AM');
  });

  it.each([
    [new Date('2025-03-08T17:00:00Z'), 'Saturday, March 8, 2025'],
    ['2025-03-08', 'Saturday, March 8, 2025'],
    [new Date('2025-03-09T03:00:00Z'), 'Saturday, March 8, 2025'], // 10 PM Saturday in Detroit
    ['2024-02-29', 'Thursday, February 29, 2024'],
  ])('formatLongDate(%s) = %s', (value, expected) => {
    expect(formatLongDate(value)).toBe(expected);
  });

  it.each([
    ['2025-03', 'March 2025'],
    ['2025-12-31', 'December 2025'],
    [new Date('2025-04-01T02:00:00Z'), 'March 2025'],
  ])('formatMonthTitle(%s) = %s', (value, expected) => {
    expect(formatMonthTitle(value)).toBe(expected);
  });

  it.each([
    ['2026-03-10', 'March 8 – 14, 2026'],
    ['2026-03-08', 'March 8 – 14, 2026'],
    ['2026-03-14', 'March 8 – 14, 2026'],
    ['2026-03-31', 'March 29 – April 4, 2026'],
    ['2025-12-31', 'December 28, 2025 – January 3, 2026'],
  ])('formatWeekTitle(%s) = %s', (key, expected) => {
    expect(formatWeekTitle(key)).toBe(expected);
  });

  it('formats weekday and day number helpers', () => {
    expect(formatWeekdayShort('2025-03-08')).toBe('Sat');
    expect(dayOfMonth('2025-03-08')).toBe(8);
  });

  it('formats a day label without the year', () => {
    expect(formatDayLabel('2026-11-17')).toBe('Tuesday, November 17');
    expect(formatDayLabel('2025-03-09')).toBe('Sunday, March 9');
  });
});

describe('isToday and isSameDay', () => {
  it('compares campus days, not UTC days', () => {
    // Both are March 20 in Detroit but different UTC dates.
    const evening = new Date('2025-03-21T02:00:00Z');
    const morning = new Date('2025-03-20T13:00:00Z');
    expect(isSameDay(evening, morning)).toBe(true);
    expect(isSameDay(evening, new Date('2025-03-21T05:00:00Z'))).toBe(false);
  });

  it('treats campus midnight as the day boundary through DST', () => {
    // 04:59:59Z is 11:59:59 PM on Mar 8; 05:00:00Z is midnight starting Mar 9.
    expect(isSameDay(new Date('2025-03-09T04:59:59Z'), new Date('2025-03-09T05:00:00Z'))).toBe(
      false,
    );
    // Spring forward: the 23-hour day ends at 04:00Z.
    expect(isSameDay(new Date('2025-03-10T03:59:59Z'), new Date('2025-03-09T05:00:00Z'))).toBe(
      true,
    );
    expect(isSameDay(new Date('2025-03-10T04:00:00Z'), new Date('2025-03-09T05:00:00Z'))).toBe(
      false,
    );
  });

  it('isToday and isTodayKey use the supplied now', () => {
    const now = new Date('2025-03-21T02:00:00Z'); // 10 PM March 20 in Detroit
    expect(isToday(new Date('2025-03-20T14:00:00Z'), now)).toBe(true);
    expect(isToday(new Date('2025-03-21T14:00:00Z'), now)).toBe(false);
    expect(isTodayKey('2025-03-20', now)).toBe(true);
    expect(isTodayKey('2025-03-21', now)).toBe(false);
  });

  it('exposes campus day and month keys', () => {
    expect(toDayKey(new Date('2025-04-01T02:00:00Z'))).toBe('2025-03-31');
    expect(toMonthKey(new Date('2025-04-01T02:00:00Z'))).toBe('2025-03');
  });
});

describe('groupEventsByDay', () => {
  const event = (id: string, starts_at: string, ends_at: string) => ({ id, starts_at, ends_at });

  it('groups single-day events and sorts each day by start time', () => {
    const grouped = groupEventsByDay([
      event('late', '2025-07-05T00:00:00Z', '2025-07-05T01:00:00Z'), // 8 PM Jul 4
      event('early', '2025-07-04T14:00:00Z', '2025-07-04T15:00:00Z'), // 10 AM Jul 4
      event('other', '2025-07-05T16:00:00Z', '2025-07-05T17:00:00Z'), // Jul 5
    ]);
    expect([...grouped.keys()].sort()).toEqual(['2025-07-04', '2025-07-05']);
    expect(grouped.get('2025-07-04')?.map((e) => e.id)).toEqual(['early', 'late']);
    expect(grouped.get('2025-07-05')?.map((e) => e.id)).toEqual(['other']);
  });

  it('puts an event under the campus day, not the UTC day', () => {
    // 9 PM in Detroit on Mar 20 is 01:00 UTC on Mar 21.
    const grouped = groupEventsByDay([event('a', '2025-03-21T01:00:00Z', '2025-03-21T02:00:00Z')]);
    expect([...grouped.keys()]).toEqual(['2025-03-20']);
  });

  it('shows an event that crosses midnight on each day it touches', () => {
    // 10 PM Mar 7 to 3 AM Mar 8, Detroit.
    const grouped = groupEventsByDay([
      event('night', '2025-03-08T03:00:00Z', '2025-03-08T08:00:00Z'),
    ]);
    expect([...grouped.keys()].sort()).toEqual(['2025-03-07', '2025-03-08']);
    expect(grouped.get('2025-03-07')?.[0]?.id).toBe('night');
    expect(grouped.get('2025-03-08')?.[0]?.id).toBe('night');
  });

  it('shows a multi-day event on every day, including across the spring DST change', () => {
    // Sat 6 PM Mar 8 to Mon 9 AM Mar 10, Detroit.
    const grouped = groupEventsByDay([
      event('trip', '2025-03-08T23:00:00Z', '2025-03-10T13:00:00Z'),
    ]);
    expect([...grouped.keys()].sort()).toEqual(['2025-03-08', '2025-03-09', '2025-03-10']);
  });

  it('does not spill onto the next day when an event ends exactly at midnight', () => {
    // 8 PM Mar 7 until campus midnight (05:00Z).
    const grouped = groupEventsByDay([
      event('edge', '2025-03-08T01:00:00Z', '2025-03-08T05:00:00Z'),
    ]);
    expect([...grouped.keys()]).toEqual(['2025-03-07']);
  });

  it('skips events with unreadable dates and returns an empty map for no events', () => {
    expect(groupEventsByDay([event('bad', 'nope', 'nope')]).size).toBe(0);
    expect(groupEventsByDay([]).size).toBe(0);
  });
});

describe('clock times typed into forms', () => {
  it.each([
    ['00:00', true],
    ['09:05', true],
    ['23:59', true],
    ['24:00', false],
    ['9:05', false],
    ['12:60', false],
    ['noon', false],
    ['', false],
  ])('isValidTimeKey(%j) is %s', (value, expected) => {
    expect(isValidTimeKey(value)).toBe(expected);
  });

  it.each([
    // [day, time, expected UTC instant]
    ['2026-03-10', '10:00', '2026-03-10T14:00:00.000Z'], // EDT, UTC-4
    ['2026-01-15', '10:00', '2026-01-15T15:00:00.000Z'], // EST, UTC-5
    ['2026-03-08', '01:59', '2026-03-08T06:59:00.000Z'], // last minute before spring forward
    ['2026-03-08', '03:00', '2026-03-08T07:00:00.000Z'], // first minute after it
    ['2026-03-08', '02:30', '2026-03-08T07:30:00.000Z'], // does not exist: read as after the jump
    ['2026-11-01', '00:30', '2026-11-01T04:30:00.000Z'], // still EDT
    ['2026-11-01', '03:00', '2026-11-01T08:00:00.000Z'], // after falling back, EST
  ])('campusInstant(%s, %s) is %s', (day, time, expected) => {
    expect(campusInstant(day, time)?.toISOString()).toBe(expected);
  });

  it.each([
    ['2026-02-30', '10:00'],
    ['not a day', '10:00'],
    ['2026-03-10', '25:00'],
    ['2026-03-10', ''],
  ])('campusInstant(%j, %j) is null', (day, time) => {
    expect(campusInstant(day, time)).toBeNull();
  });

  it('reads back the clock time an instant shows on campus', () => {
    expect(toTimeKey(new Date('2026-03-10T14:00:00Z'))).toBe('10:00');
    expect(toTimeKey(new Date('2026-01-15T15:05:00Z'))).toBe('10:05');
    expect(toTimeKey(new Date('2026-03-11T03:30:00Z'))).toBe('23:30');
  });

  it.each([
    ['09:00', '10:00'],
    ['18:30', '19:30'],
    ['22:59', '23:59'],
    ['23:00', '23:59'],
    ['23:30', '23:59'],
    ['not a time', 'not a time'],
  ])('oneHourLater(%s) is %s', (time, expected) => {
    expect(oneHourLater(time)).toBe(expected);
  });

  it.each([
    ['2026-03-10T14:20:00Z', '2026-03-10', '11:00', '12:00'],
    ['2026-03-10T14:00:00Z', '2026-03-10', '11:00', '12:00'],
    ['2026-03-11T02:10:00Z', '2026-03-10', '23:00', '23:59'],
    ['2026-03-11T03:30:00Z', '2026-03-11', '00:00', '01:00'],
  ])('defaultEventTimes(%s) is %s from %s to %s', (now, date, start, end) => {
    expect(defaultEventTimes(new Date(now))).toEqual({ date, start, end });
  });

  it.each([
    ['2026-07-01T16:00:00Z', 'Eastern Daylight Time'],
    ['2026-01-15T16:00:00Z', 'Eastern Standard Time'],
  ])('names the campus zone at %s: %s', (instant, name) => {
    expect(formatZoneName(new Date(instant))).toBe(name);
  });
});

describe('device time zone differs from campus time zone', () => {
  const originalTz = process.env.TZ;

  beforeEach(() => {
    process.env.TZ = 'Pacific/Auckland'; // UTC+13 in March, a very different day than Detroit
  });

  afterEach(() => {
    if (originalTz === undefined) delete process.env.TZ;
    else process.env.TZ = originalTz;
  });

  it('actually changes the device zone for this test', () => {
    // 2025-03-08T17:00Z is Mar 9, 6 AM in Auckland.
    expect(new Date('2025-03-08T17:00:00Z').getDate()).toBe(9);
  });

  it('still computes ranges, keys and text in the campus zone', () => {
    expect(toDayKey(new Date('2025-03-08T17:00:00Z'))).toBe('2025-03-08');
    expect(formatTime(new Date('2025-07-04T23:30:00Z'))).toBe('7:30 PM');
    expect(formatLongDate(new Date('2025-03-08T17:00:00Z'))).toBe('Saturday, March 8, 2025');
    expect(iso(dayRange('2025-03-09').start)).toBe('2025-03-09T05:00:00.000Z');
    expect(iso(monthGrid('2025-03').range.start)).toBe('2025-02-23T05:00:00.000Z');
    expect(parseDayParam('nope', new Date('2025-03-21T02:00:00Z'))).toBe('2025-03-20');
    expect(isSameDay(new Date('2025-03-21T02:00:00Z'), new Date('2025-03-20T13:00:00Z'))).toBe(
      true,
    );
  });

  it('groups a midnight-spanning event by campus days', () => {
    const grouped = groupEventsByDay([
      { starts_at: '2025-03-08T03:00:00Z', ends_at: '2025-03-08T08:00:00Z' },
    ]);
    expect([...grouped.keys()].sort()).toEqual(['2025-03-07', '2025-03-08']);
  });
});
