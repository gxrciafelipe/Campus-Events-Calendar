import { describe, expect, it } from 'vitest';
import { isHighlighted } from './highlight';

// Noon in Detroit on December 8, 2026, so "today" is 2026-12-08 in the campus time zone.
const now = new Date('2026-12-08T17:00:00Z');

describe('isHighlighted', () => {
  it.each([
    ['today, with nothing selected', '2026-12-08', null, true],
    ['another day, with nothing selected', '2026-12-09', null, false],
    ['the selected day', '2026-12-15', '2026-12-15', true],
    ['today, when another day is selected', '2026-12-08', '2026-12-15', false],
    ['today, when today is selected', '2026-12-08', '2026-12-08', true],
  ] as const)('%s', (_label, key, selectedKey, expected) => {
    expect(isHighlighted(key, selectedKey, now)).toBe(expected);
  });
});
