import { Skeleton } from '../../components/ui';

/** Shaped like the loaded dialog body: title, organization, going button, three detail rows, description. */
export function EventDialogSkeleton() {
  // The dialog surface is already `bg-subtle` in dark mode, so the blocks step back to `bg` there.
  const block = (className: string) => <Skeleton className={`${className} dark:bg-bg`} />;

  return (
    <div aria-busy="true" className="flex flex-col gap-4 p-4 md:p-6">
      {block('h-8 w-3/4')}
      {block('h-4 w-1/4')}
      {block('h-12 w-full')}
      <div className="flex flex-col gap-3">
        {block('h-4 w-2/3')}
        {block('h-4 w-1/2')}
        {block('h-4 w-1/3')}
      </div>
      <div className="flex flex-col gap-2">
        {block('h-4 w-full')}
        {block('h-4 w-full')}
        {block('h-4 w-2/3')}
      </div>
    </div>
  );
}
