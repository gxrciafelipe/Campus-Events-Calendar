import { Skeleton } from '../../components/ui';

interface MonthSkeletonProps {
  /** Weeks in the month being loaded (4 to 6), so the skeleton has the grid's height. */
  weeks: number;
}

const WEEKDAY_COLUMNS = [0, 1, 2, 3, 4, 5, 6];

/** A month-shaped placeholder: a header row of seven columns and one row of seven cells per week. */
export function MonthSkeleton({ weeks }: MonthSkeletonProps) {
  return (
    <div role="status" aria-busy="true" aria-label="Loading events">
      <div className="grid grid-cols-7">
        {WEEKDAY_COLUMNS.map((column) => (
          <div key={column} className="flex justify-center py-2">
            <Skeleton className="h-4 w-8" />
          </div>
        ))}
      </div>
      {Array.from({ length: weeks }, (_, week) => (
        <div key={week} className="grid grid-cols-7 border-s border-t border-line last:border-b">
          {WEEKDAY_COLUMNS.map((column) => (
            <div
              key={column}
              className="flex min-h-12 flex-col gap-1 border-e border-line p-1 md:p-2"
            >
              <Skeleton className="h-6 w-6 self-center md:self-start" />
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
