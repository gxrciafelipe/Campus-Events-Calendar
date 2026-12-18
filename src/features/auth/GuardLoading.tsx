import { Skeleton } from '../../components/ui';

/** Shown by the route guards while the session or profile is still loading. */
export function GuardLoading() {
  return (
    <div aria-busy="true" aria-label="Checking your access" className="flex flex-col gap-4">
      <Skeleton className="h-8 w-1/3" />
      <Skeleton className="h-12 w-1/2" />
    </div>
  );
}
