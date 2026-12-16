import { Skeleton } from '../../components/ui';

const ROWS = [0, 1, 2];

/** Placeholder rows with the shape of an agenda row: time, title, organization and place. */
export function AgendaSkeleton() {
  return (
    <div role="status" aria-busy="true" aria-label="Loading events" className="flex flex-col">
      {ROWS.map((row) => (
        <div key={row} className="flex min-h-12 flex-col gap-1 py-2">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-5 w-2/3" />
          <Skeleton className="h-4 w-48" />
        </div>
      ))}
    </div>
  );
}
