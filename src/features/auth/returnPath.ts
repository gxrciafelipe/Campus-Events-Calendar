const STORAGE_KEY = 'auth:return-to';
const DEFAULT_PATH = '/';

/** Pages that must never be the destination after signing in, or the user would loop. */
const AUTH_PATHS = ['/sign-in', '/sign-up', '/auth/callback'];

/** Accepts only same-site paths such as `/about?x=1`; anything else falls back to the calendar. */
export function sanitizeReturnPath(value: unknown): string {
  if (typeof value !== 'string' || !value.startsWith('/')) {
    return DEFAULT_PATH;
  }
  if (value.startsWith('//') || value.startsWith('/\\') || /\p{Cc}/u.test(value)) {
    return DEFAULT_PATH;
  }
  const pathname = value.split(/[?#]/)[0] ?? '';
  if (AUTH_PATHS.some((path) => pathname === path || pathname.startsWith(`${path}/`))) {
    return DEFAULT_PATH;
  }
  return value;
}

// The Google round trip leaves the app, so the page to come back to is kept in sessionStorage.
export function rememberReturnPath(path: string): void {
  try {
    window.sessionStorage.setItem(STORAGE_KEY, sanitizeReturnPath(path));
  } catch {
    // Storage can be blocked; the user then lands on the calendar.
  }
}

export function readReturnPath(): string {
  try {
    return sanitizeReturnPath(window.sessionStorage.getItem(STORAGE_KEY));
  } catch {
    return DEFAULT_PATH;
  }
}
