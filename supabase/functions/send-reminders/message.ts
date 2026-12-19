import { formatCampusTime } from './campus.ts';

export interface DigestEvent {
  id: string;
  title: string;
  /** ISO timestamp from events.starts_at. */
  startsAt: string;
}

/**
 * The push payload read by public/push-handlers.js. A click opens the day view for `day`;
 * `eventId` is only for service workers installed before the day view was supported.
 */
export interface DigestMessage {
  title: string;
  body: string;
  day: string;
  eventId: string;
}

/** Earliest first; events starting together keep a stable order. */
function byStart(a: DigestEvent, b: DigestEvent): number {
  const difference = Date.parse(a.startsAt) - Date.parse(b.startsAt);
  if (difference !== 0) return difference;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/**
 * One notification for a person's day: the first event's title and time, and how many more
 * follow. `day` is the campus day key the notification opens.
 */
export function buildDigest(events: readonly DigestEvent[], day: string): DigestMessage {
  const [first, ...rest] = [...events].sort(byStart);
  if (first === undefined) throw new RangeError('A digest needs at least one event');

  const time = formatCampusTime(new Date(first.startsAt));
  const more = rest.length > 0 ? ` · +${rest.length} more` : '';
  return {
    title: `Today: ${first.title}`,
    body: `Starts at ${time}${more}`,
    day,
    eventId: first.id,
  };
}
