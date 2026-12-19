// Campus clock for the reminder sender. The function cannot import src/lib (a Vite module graph),
// so the zone is repeated here, as it is in the reminders_due() SQL function.

/** Same value as CAMPUS_TIME_ZONE in src/lib/config.ts. */
export const CAMPUS_TIME_ZONE = 'America/Detroit';

/** The campus hour the daily digest goes out in (PLAN.md section 8): 08:00 to 08:59. */
export const REMINDER_HOUR = 8;

const partsFormat = new Intl.DateTimeFormat('en-US', {
  timeZone: CAMPUS_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  hourCycle: 'h23',
});

const timeFormat = new Intl.DateTimeFormat('en-US', {
  timeZone: CAMPUS_TIME_ZONE,
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
});

function campusParts(instant: Date): Record<string, string> {
  const parts: Record<string, string> = {};
  for (const part of partsFormat.formatToParts(instant)) parts[part.type] = part.value;
  return parts;
}

/** The campus calendar day of an instant, as `yyyy-mm-dd` (the app's day key). */
export function campusDayKey(instant: Date): string {
  const parts = campusParts(instant);
  return `${parts.year}-${parts.month}-${parts.day}`;
}

/** The campus hour of an instant, 0 to 23. */
export function campusHour(instant: Date): number {
  return Number(campusParts(instant).hour);
}

/** "7:30 PM", like formatTime in src/lib/dates.ts. */
export function formatCampusTime(instant: Date): string {
  // Newer ICU data puts a narrow no-break space before AM/PM; the app shows a plain space.
  return timeFormat.format(instant).replace(/\s/gu, ' ');
}
