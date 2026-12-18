import { TZDate, tz } from '@date-fns/tz';
import { format } from 'date-fns';
import { CAMPUS_TIME_ZONE } from './config';

/**
 * All calendar date math lives here, always in the campus time zone and never
 * in the device zone.
 *
 * Two kinds of values:
 * - A day key `yyyy-mm-dd` and a month key `yyyy-mm` name a calendar day or month
 *   on campus. Moving between days is pure calendar arithmetic (no zone needed).
 * - An instant is a `Date` (a UTC moment). Query ranges are instants, half-open:
 *   `start` is included, `end` is not.
 */

export type DayKey = string;
export type MonthKey = string;

export interface InstantRange {
  start: Date;
  end: Date;
}

export interface MonthGridDay {
  key: DayKey;
  inMonth: boolean;
}

export interface MonthGrid {
  monthKey: MonthKey;
  /** Weeks of seven days, Sunday first, including leading and trailing days. */
  weeks: MonthGridDay[][];
  /** Instants covering the whole grid, ready to query. */
  range: InstantRange;
}

const zone = tz(CAMPUS_TIME_ZONE);

const MIN_YEAR = 1970;
const MAX_YEAR = 2100;
const DAY_MS = 24 * 60 * 60 * 1000;
const DAY_KEY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTH_KEY_PATTERN = /^(\d{4})-(\d{2})$/;

// ---------------------------------------------------------------------------
// Keys

function pad(value: number, length = 2): string {
  return String(value).padStart(length, '0');
}

function makeDayKey(year: number, month: number, day: number): DayKey {
  return `${pad(year, 4)}-${pad(month)}-${pad(day)}`;
}

/** Day arithmetic on a key's calendar date. Uses UTC only as a calendar, never as a zone. */
function keyToUtcMs(key: DayKey): number | null {
  const match = DAY_KEY_PATTERN.exec(key);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < MIN_YEAR || year > MAX_YEAR) return null;
  const ms = Date.UTC(year, month - 1, day);
  const check = new Date(ms);
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }
  return ms;
}

function utcMsToKey(ms: number): DayKey {
  const date = new Date(ms);
  return makeDayKey(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
}

/** Whether a string is a real `yyyy-mm-dd` day inside the supported years. */
export function isValidDayKey(value: string | null | undefined): value is DayKey {
  return typeof value === 'string' && keyToUtcMs(value) !== null;
}

/** Whether a string is a real `yyyy-mm` month inside the supported years. */
export function isValidMonthKey(value: string | null | undefined): value is MonthKey {
  if (typeof value !== 'string') return false;
  const match = MONTH_KEY_PATTERN.exec(value);
  return match !== null && keyToUtcMs(`${value}-01`) !== null;
}

export function addDays(key: DayKey, amount: number): DayKey {
  const ms = keyToUtcMs(key);
  if (ms === null) return key;
  return utcMsToKey(ms + amount * DAY_MS);
}

export function addMonths(monthKey: MonthKey, amount: number): MonthKey {
  const ms = keyToUtcMs(`${monthKey}-01`);
  if (ms === null) return monthKey;
  const date = new Date(ms);
  const next = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + amount, 1));
  return utcMsToKey(next.getTime()).slice(0, 7);
}

// ---------------------------------------------------------------------------
// Instants and campus days

/** The campus day (`yyyy-mm-dd`) an instant falls on. */
export function toDayKey(instant: Date): DayKey {
  return format(instant, 'yyyy-MM-dd', { in: zone });
}

/** The campus month (`yyyy-mm`) an instant falls on. */
export function toMonthKey(instant: Date): MonthKey {
  return format(instant, 'yyyy-MM', { in: zone });
}

/** The instant at which a campus day begins (local midnight in the campus zone). */
export function startOfDayInstant(key: DayKey): Date {
  const match = DAY_KEY_PATTERN.exec(key);
  if (!match || keyToUtcMs(key) === null) {
    throw new RangeError(`Invalid day key: ${key}`);
  }
  const instant = new TZDate(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]),
    CAMPUS_TIME_ZONE,
  );
  return new Date(instant.getTime());
}

// ---------------------------------------------------------------------------
// Clock times typed into forms

export type TimeKey = string;

const TIME_KEY_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;
const HOUR_MS = 60 * 60 * 1000;
const LAST_MINUTE: TimeKey = '23:59';

/** Whether a string is a real `HH:mm` clock time on a 24-hour clock. */
export function isValidTimeKey(value: string | null | undefined): value is TimeKey {
  return typeof value === 'string' && TIME_KEY_PATTERN.test(value);
}

/** The `HH:mm` clock time an instant shows on campus. */
export function toTimeKey(instant: Date): TimeKey {
  return format(instant, 'HH:mm', { in: zone });
}

/**
 * The instant a campus day and clock time name, or null when either is not valid. A time that
 * does not exist because clocks jump forward is read as the moment after the jump.
 */
export function campusInstant(day: DayKey, time: TimeKey): Date | null {
  const dayMatch = DAY_KEY_PATTERN.exec(day);
  const timeMatch = TIME_KEY_PATTERN.exec(time);
  if (!dayMatch || !timeMatch || keyToUtcMs(day) === null) return null;
  const instant = new TZDate(
    Number(dayMatch[1]),
    Number(dayMatch[2]) - 1,
    Number(dayMatch[3]),
    Number(timeMatch[1]),
    Number(timeMatch[2]),
    CAMPUS_TIME_ZONE,
  );
  return new Date(instant.getTime());
}

/** One hour after a clock time, stopping at 23:59 because an event form covers a single day. */
export function oneHourLater(time: TimeKey): TimeKey {
  const match = TIME_KEY_PATTERN.exec(time);
  if (!match) return time;
  const minutes = Number(match[1]) * 60 + Number(match[2]) + 60;
  if (minutes >= 24 * 60) return LAST_MINUTE;
  return `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
}

/** A new event's starting point: the next full hour on campus, lasting one hour. */
export function defaultEventTimes(now: Date = new Date()): {
  date: DayKey;
  start: TimeKey;
  end: TimeKey;
} {
  const next = new Date(Math.floor(now.getTime() / HOUR_MS) * HOUR_MS + HOUR_MS);
  const start = toTimeKey(next);
  return { date: toDayKey(next), start, end: oneHourLater(start) };
}

/** "Eastern Daylight Time" or "Eastern Standard Time": the campus zone's name at that moment. */
export function formatZoneName(instant: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: CAMPUS_TIME_ZONE,
    timeZoneName: 'long',
  }).formatToParts(instant);
  return parts.find((part) => part.type === 'timeZoneName')?.value ?? CAMPUS_TIME_ZONE;
}

// ---------------------------------------------------------------------------
// Route params. Invalid input falls back to today (or the month of today).

/** Parse a `yyyy-mm` route param; anything invalid becomes the current campus month. */
export function parseMonthParam(
  param: string | null | undefined,
  now: Date = new Date(),
): MonthKey {
  return isValidMonthKey(param) ? param : toMonthKey(now);
}

/** Parse a `yyyy-mm-dd` route param; anything invalid becomes the current campus day. */
export function parseDayParam(param: string | null | undefined, now: Date = new Date()): DayKey {
  return isValidDayKey(param) ? param : toDayKey(now);
}

/** Build the `yyyy-mm` route param for a day key or an instant. */
export function buildMonthParam(value: DayKey | MonthKey | Date): MonthKey {
  if (value instanceof Date) return toMonthKey(value);
  return value.slice(0, 7);
}

/** Build the `yyyy-mm-dd` route param for an instant. */
export function buildDayParam(value: DayKey | Date): DayKey {
  return value instanceof Date ? toDayKey(value) : value;
}

// ---------------------------------------------------------------------------
// Ranges (UTC instants for querying; end is exclusive)

export function dayRange(key: DayKey): InstantRange {
  return { start: startOfDayInstant(key), end: startOfDayInstant(addDays(key, 1)) };
}

/** Day of week for a day key, 0 = Sunday. */
function weekdayOf(key: DayKey): number {
  const ms = keyToUtcMs(key);
  return ms === null ? 0 : new Date(ms).getUTCDay();
}

/** The Sunday that starts the week containing `key`. */
export function startOfWeekKey(key: DayKey): DayKey {
  return addDays(key, -weekdayOf(key));
}

/** The seven day keys of the week (Sunday first) containing `key`. */
export function weekDays(key: DayKey): DayKey[] {
  const first = startOfWeekKey(key);
  return Array.from({ length: 7 }, (_, index) => addDays(first, index));
}

export function weekRange(key: DayKey): InstantRange {
  const first = startOfWeekKey(key);
  return { start: startOfDayInstant(first), end: startOfDayInstant(addDays(first, 7)) };
}

export function monthGrid(monthKey: MonthKey): MonthGrid {
  const firstOfMonth = `${monthKey}-01`;
  const nextMonthFirst = `${addMonths(monthKey, 1)}-01`;
  const lastOfMonth = addDays(nextMonthFirst, -1);
  const gridStart = startOfWeekKey(firstOfMonth);
  const gridEnd = addDays(startOfWeekKey(lastOfMonth), 7);

  const weeks: MonthGridDay[][] = [];
  for (let weekStart = gridStart; weekStart < gridEnd; weekStart = addDays(weekStart, 7)) {
    weeks.push(weekDays(weekStart).map((key) => ({ key, inMonth: key.slice(0, 7) === monthKey })));
  }

  return {
    monthKey,
    weeks,
    range: { start: startOfDayInstant(gridStart), end: startOfDayInstant(gridEnd) },
  };
}

// ---------------------------------------------------------------------------
// Comparison

export function isSameDay(a: Date, b: Date): boolean {
  return toDayKey(a) === toDayKey(b);
}

export function isToday(instant: Date, now: Date = new Date()): boolean {
  return isSameDay(instant, now);
}

export function isTodayKey(key: DayKey, now: Date = new Date()): boolean {
  return key === toDayKey(now);
}

// ---------------------------------------------------------------------------
// Formatting (all in the campus zone)

/** "7:30 PM" */
export function formatTime(instant: Date): string {
  return format(instant, 'h:mm a', { in: zone });
}

/** "7:30 PM – 9:00 PM". When the end is on another campus day it is prefixed: "7:30 PM – Sun 1:00 AM". */
export function formatTimeRange(start: Date, end: Date): string {
  const endText = isSameDay(start, end)
    ? formatTime(end)
    : `${format(end, 'EEE', { in: zone })} ${formatTime(end)}`;
  return `${formatTime(start)} – ${endText}`;
}

/** "Saturday, March 8, 2025" for an instant or a day key. */
export function formatLongDate(value: Date | DayKey): string {
  const instant = value instanceof Date ? value : startOfDayInstant(value);
  return format(instant, 'EEEE, MMMM d, yyyy', { in: zone });
}

/** "Tuesday, November 17" for a day key, the date part of a grid cell's accessible name. */
export function formatDayLabel(key: DayKey): string {
  return format(startOfDayInstant(key), 'EEEE, MMMM d', { in: zone });
}

/** "March 2025" for a month key, day key or instant. */
export function formatMonthTitle(value: Date | DayKey | MonthKey): string {
  const instant =
    value instanceof Date ? value : startOfDayInstant(value.length === 7 ? `${value}-01` : value);
  return format(instant, 'MMMM yyyy', { in: zone });
}

/**
 * The Sunday-to-Saturday week containing `key`, as a title:
 * "March 8 – 14, 2026", "March 29 – April 4, 2026" or "December 28, 2025 – January 3, 2026".
 */
export function formatWeekTitle(key: DayKey): string {
  const first = startOfWeekKey(key);
  const last = addDays(first, 6);
  const firstAt = startOfDayInstant(first);
  const lastAt = startOfDayInstant(last);
  if (first.slice(0, 4) !== last.slice(0, 4)) {
    return `${format(firstAt, 'MMMM d, yyyy', { in: zone })} – ${format(lastAt, 'MMMM d, yyyy', { in: zone })}`;
  }
  if (first.slice(0, 7) !== last.slice(0, 7)) {
    return `${format(firstAt, 'MMMM d', { in: zone })} – ${format(lastAt, 'MMMM d, yyyy', { in: zone })}`;
  }
  return `${format(firstAt, 'MMMM d', { in: zone })} – ${format(lastAt, 'd, yyyy', { in: zone })}`;
}

/** "Sat" for a day key, used in grid headers and agenda rows. */
export function formatWeekdayShort(key: DayKey): string {
  return format(startOfDayInstant(key), 'EEE', { in: zone });
}

/** Day of month as a number, for grid cells. */
export function dayOfMonth(key: DayKey): number {
  return Number(key.slice(8, 10));
}

// ---------------------------------------------------------------------------
// Grouping

interface TimedEvent {
  starts_at: string;
  ends_at: string;
}

/**
 * Group events by the campus days they touch. An event that crosses midnight
 * appears under every day it touches. An event ending exactly at midnight does
 * not touch the next day. Each day's events are sorted by start time.
 */
export function groupEventsByDay<T extends TimedEvent>(events: readonly T[]): Map<DayKey, T[]> {
  const groups = new Map<DayKey, T[]>();

  for (const event of events) {
    const start = new Date(event.starts_at);
    const end = new Date(event.ends_at);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) continue;

    const firstDay = toDayKey(start);
    // The last instant the event occupies; for a zero-length event that is its start.
    const lastDay = end > start ? toDayKey(new Date(end.getTime() - 1)) : firstDay;

    for (let day = firstDay; day <= lastDay; day = addDays(day, 1)) {
      const bucket = groups.get(day);
      if (bucket) bucket.push(event);
      else groups.set(day, [event]);
    }
  }

  for (const bucket of groups.values()) {
    bucket.sort((a, b) => new Date(a.starts_at).getTime() - new Date(b.starts_at).getTime());
  }

  return groups;
}
