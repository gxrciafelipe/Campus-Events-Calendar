import { describe, expect, it } from 'vitest';
import { badgeProgressLine } from './badgeProgress';

const CATALOGUE = [1, 5, 10, 25, 50].map((threshold) => ({
  id: `b${threshold}`,
  name: `Badge ${threshold}`,
  threshold,
}));

describe('badgeProgressLine', () => {
  it.each([
    [0, '1 more event to reach 1'],
    [1, '4 more events to reach 5'],
    [4, '1 more event to reach 5'],
    [5, '5 more events to reach 10'],
    [24, '1 more event to reach 25'],
    [50, null],
    [60, null],
  ])('at %i verified events says %s', (count, expected) => {
    expect(badgeProgressLine(count, CATALOGUE)).toBe(expected);
  });

  it('does not depend on catalogue order', () => {
    expect(badgeProgressLine(1, [...CATALOGUE].reverse())).toBe('4 more events to reach 5');
  });

  it('says nothing when there are no badges', () => {
    expect(badgeProgressLine(3, [])).toBeNull();
  });
});
