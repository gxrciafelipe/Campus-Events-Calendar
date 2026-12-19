import { useId } from 'react';
import { EmptyState, ErrorState, Skeleton } from '../../components/ui';
import { BadgeList } from './BadgeList';
import { badgeProgressLine } from './badgeProgress';
import type { MyBadges } from './queries';

interface BadgesSectionProps {
  /** `undefined` while loading. */
  badges: MyBadges | undefined;
  /** Verified events the user has; drives the progress line. `undefined` while loading. */
  verifiedCount: number | undefined;
  isError: boolean;
  onRetry: () => void;
}

/** Earned badges (name, date, a numeral mark) and one line of progress to the next. */
export function BadgesSection({ badges, verifiedCount, isError, onRetry }: BadgesSectionProps) {
  const headingId = useId();
  const progress =
    badges !== undefined && verifiedCount !== undefined
      ? badgeProgressLine(verifiedCount, badges.catalogue)
      : null;

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-4">
      <h2 id={headingId} className="text-section font-semibold text-balance">
        Badges
      </h2>
      {isError ? (
        <ErrorState message="Couldn't load your badges." onRetry={onRetry} />
      ) : badges === undefined ? (
        <div role="status" aria-busy="true" aria-label="Loading your badges">
          <Skeleton className="h-12 w-full" />
        </div>
      ) : badges.earned.length === 0 ? (
        <EmptyState message="Attend an event and have a host check you in to earn your first badge" />
      ) : (
        <>
          <BadgeList badges={badges.earned} />
          {progress !== null ? <p className="text-secondary text-text-muted">{progress}</p> : null}
        </>
      )}
    </section>
  );
}
