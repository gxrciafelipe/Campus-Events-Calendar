import { APP_NAME } from '../../../lib/config';

/** What a calendar entry needs from an event. */
export interface CalendarEvent {
  id: string;
  title: string;
  description: string;
  location: string;
  /** ISO instants, as stored. */
  starts_at: string;
  ends_at: string;
}

const CRLF = '\r\n';
/** RFC 5545 §3.1: a content line is at most 75 octets, not counting the line break. */
const MAX_OCTETS = 75;
/** The identifier suffix. It never changes, so an event keeps one UID for good. */
const UID_DOMAIN = 'campus-events-calendar';

const encoder = new TextEncoder();

/** "20260310T140000Z": an instant in UTC, the form both Google Calendar and iCalendar take. */
export function formatUtcStamp(instant: string | Date): string {
  const date = typeof instant === 'string' ? new Date(instant) : instant;
  return date
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}/, '');
}

/** RFC 5545 §3.3.11: backslash, semicolon and comma are escaped; line breaks become `\n`. */
export function escapeIcsText(text: string): string {
  return text
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r\n|\r|\n/g, '\\n');
}

/**
 * Folds one content line at 75 octets. Continuation lines start with a space, which counts toward
 * their 75. A character is never split across lines, so multi-byte text (emoji) stays intact.
 */
export function foldLine(line: string): string {
  const lines: string[] = [];
  let current = '';
  let octets = 0;
  for (const char of line) {
    const size = encoder.encode(char).length;
    const limit = lines.length === 0 ? MAX_OCTETS : MAX_OCTETS - 1;
    if (octets + size > limit) {
      lines.push(current);
      current = '';
      octets = 0;
    }
    current += char;
    octets += size;
  }
  lines.push(current);
  return lines.join(`${CRLF} `);
}

export interface BuildIcsOptions {
  /** The event's page, so the entry links back to it. */
  url: string;
  /** When the file is made. Passed in so output is reproducible. */
  now?: Date;
}

/** A single-event iCalendar file (RFC 5545), lines separated by CRLF. */
export function buildIcs(event: CalendarEvent, { url, now = new Date() }: BuildIcsOptions): string {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    `PRODID:-//${APP_NAME}//EN`,
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${event.id}@${UID_DOMAIN}`,
    `DTSTAMP:${formatUtcStamp(now)}`,
    `DTSTART:${formatUtcStamp(event.starts_at)}`,
    `DTEND:${formatUtcStamp(event.ends_at)}`,
    `SUMMARY:${escapeIcsText(event.title)}`,
    ...(event.location !== '' ? [`LOCATION:${escapeIcsText(event.location)}`] : []),
    ...(event.description !== '' ? [`DESCRIPTION:${escapeIcsText(event.description)}`] : []),
    `URL:${url}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ];
  return lines.map(foldLine).join(CRLF) + CRLF;
}

/** "movie-night.ics": lowercase, accents dropped, anything else collapsed to hyphens. */
export function icsFileName(title: string): string {
  const slug = title
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/g, '');
  return `${slug === '' ? 'event' : slug}.ics`;
}
