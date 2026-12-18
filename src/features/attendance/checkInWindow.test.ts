import { describe, expect, it } from 'vitest';
import { checkInWindow } from './checkInWindow';

const EVENT = { starts_at: '2026-03-10T14:00:00Z', ends_at: '2026-03-10T15:30:00Z' };

describe('checkInWindow', () => {
  it.each([
    ['a day before', '2026-03-09T14:00:00Z', 'before'],
    ['one second before it opens', '2026-03-10T13:29:59Z', 'before'],
    ['the moment it opens', '2026-03-10T13:30:00Z', 'open'],
    ['during the event', '2026-03-10T14:45:00Z', 'open'],
    ['after the event ends', '2026-03-12T10:00:00Z', 'open'],
    ['the moment it closes', '2026-03-17T15:30:00Z', 'open'],
    ['one second after it closes', '2026-03-17T15:30:01Z', 'closed'],
  ])('%s is %s', (_label, now, expected) => {
    expect(checkInWindow(EVENT, new Date(now))).toBe(expected);
  });
});
