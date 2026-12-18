import type { BadgeDefinition } from './queries';

/** "2 more events to reach 5" for the next badge not yet reached, or `null` when none is left. */
export function badgeProgressLine(
  verifiedCount: number,
  catalogue: readonly BadgeDefinition[],
): string | null {
  const next = [...catalogue]
    .sort((a, b) => a.threshold - b.threshold)
    .find((badge) => badge.threshold > verifiedCount);
  if (next === undefined) return null;
  const remaining = next.threshold - verifiedCount;
  return `${remaining} more ${remaining === 1 ? 'event' : 'events'} to reach ${next.threshold}`;
}
