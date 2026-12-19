import { useId } from 'react';
import { EmptyState, ErrorState, Skeleton } from '../../components/ui';
import { BadgeList } from './BadgeList';
import type { EarnedBadge } from './queries';

interface PersonBadgesSectionProps {
  name: string;
  /** Lowest threshold first. `undefined` while loading. */
  badges: readonly EarnedBadge[] | undefined;
  isError: boolean;
  onRetry: () => void;
}

/** The badges another person shows. */
export function PersonBadgesSection({ name, badges, isError, onRetry }: PersonBadgesSectionProps) {
  const headingId = useId();

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-4">
      <h2 id={headingId} className="text-section font-semibold text-balance">
        Badges
      </h2>
      {isError ? (
        <ErrorState message={`Couldn't load ${name}'s badges.`} onRetry={onRetry} />
      ) : badges === undefined ? (
        <div role="status" aria-busy="true" aria-label="Loading badges">
          <Skeleton className="h-12 w-full" />
        </div>
      ) : badges.length === 0 ? (
        <EmptyState message={`${name} hasn't earned a badge yet`} />
      ) : (
        <BadgeList badges={badges} />
      )}
    </section>
  );
}
