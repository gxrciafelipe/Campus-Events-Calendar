import { formatLongDate } from '../../lib/dates';
import type { EarnedBadge } from './queries';

interface BadgeListProps {
  /** Lowest threshold first. */
  badges: readonly EarnedBadge[];
}

/** Earned badges: a numeral mark, the name and the date it was earned. */
export function BadgeList({ badges }: BadgeListProps) {
  return (
    <ul className="flex flex-col gap-2">
      {badges.map((badge) => (
        <li key={badge.id} className="flex items-center gap-3">
          <span
            aria-hidden="true"
            className="flex size-12 shrink-0 items-center justify-center rounded-control border border-line-strong text-body font-semibold tabular-nums"
          >
            {badge.threshold}
          </span>
          <span className="flex flex-col">
            <span className="text-body font-semibold">{badge.name}</span>
            <span className="text-secondary text-text-muted tabular-nums">
              Earned {formatLongDate(new Date(badge.awardedAt))}
            </span>
          </span>
        </li>
      ))}
    </ul>
  );
}
