import { Skeleton } from '../../components/ui';

const ROWS = [0, 1, 2];

/** Placeholder rows with the shape of an agenda row: time, title, organization and place. */
export function AgendaSkeleton() {
  return (
    <div role="status" aria-busy="true" aria-label="Loading events" className="flex flex-col">
      {ROWS.map((row) => (
        // 8 + 16 + 8 + 16 + 8 + 16 + 8: the 80px of a loaded row (20 + 24 + 20 of text, 8 above and below).
        <div key={row} className="flex min-h-12 flex-col gap-2 py-2">
          <Skeleton className="h-4 w-1/4" />
          <Skeleton className="h-4 w-2/3" />
          <Skeleton className="h-4 w-1/2" />
        </div>
      ))}
    </div>
  );
}
