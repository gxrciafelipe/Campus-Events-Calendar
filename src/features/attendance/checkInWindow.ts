const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

/** How long before the start check-in opens. Mirrors `attendance_window()` in the database. */
export const OPENS_BEFORE_MS = 30 * MINUTE;
/** How long after the end attendance can still be marked or undone. Mirrors `attendance_window()`. */
export const CLOSES_AFTER_MS = 7 * DAY;

export type CheckInWindow = 'before' | 'open' | 'closed';

/**
 * Where `now` sits against the check-in window, ends included. This only decides what the screen
 * offers; the database refuses a write outside the window whatever this says.
 */
export function checkInWindow(
  event: { starts_at: string; ends_at: string },
  now: Date,
): CheckInWindow {
  const opens = new Date(event.starts_at).getTime() - OPENS_BEFORE_MS;
  const closes = new Date(event.ends_at).getTime() + CLOSES_AFTER_MS;
  const instant = now.getTime();
  if (instant < opens) return 'before';
  if (instant > closes) return 'closed';
  return 'open';
}
