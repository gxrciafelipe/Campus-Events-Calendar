import { formatUtcStamp } from './ics';
import type { CalendarEvent } from './ics';

const TEMPLATE_URL = 'https://calendar.google.com/calendar/render';

/** Opens Google Calendar's "new event" form already filled in. */
export function googleCalendarUrl(event: CalendarEvent, eventUrl: string): string {
  const details = event.description === '' ? eventUrl : `${event.description}\n\n${eventUrl}`;
  const params: Array<[string, string]> = [
    ['action', 'TEMPLATE'],
    ['text', event.title],
    ['dates', `${formatUtcStamp(event.starts_at)}/${formatUtcStamp(event.ends_at)}`],
    ['details', details],
    ...(event.location !== '' ? [['location', event.location] as [string, string]] : []),
  ];
  const query = params.map(([key, value]) => `${key}=${encodeURIComponent(value)}`).join('&');
  return `${TEMPLATE_URL}?${query}`;
}
