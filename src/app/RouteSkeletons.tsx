import { Skeleton } from '../components/ui';

/** A page title and a couple of blocks: what a sign-in or callback page settles into. */
export function PageSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading page" className="flex max-w-prose flex-col gap-4">
      <Skeleton className="h-8 w-1/3" />
      <Skeleton className="h-12 w-1/2" />
    </div>
  );
}

/** The profile page: title, then a few sections each with a heading and a row or two. */
export function ProfileSkeleton() {
  return (
    <div
      aria-busy="true"
      aria-label="Loading your profile"
      className="mx-auto flex w-full max-w-3xl flex-col gap-8"
    >
      <Skeleton className="h-8 w-1/4" />
      {[0, 1, 2].map((section) => (
        <div key={section} className="flex flex-col gap-4">
          <Skeleton className="h-6 w-1/3" />
          <Skeleton className="h-12 w-full" />
        </div>
      ))}
    </div>
  );
}

/** The admin frame: title, section links, then the section. */
export function AdminSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading admin" className="flex flex-col gap-6">
      <Skeleton className="h-8 w-1/4" />
      <div className="flex gap-2">
        <Skeleton className="h-12 w-1/4" />
        <Skeleton className="h-12 w-1/6" />
        <Skeleton className="h-12 w-1/6" />
      </div>
      <ListSkeleton />
    </div>
  );
}

/** The member area's frame: title, then the organization's events. */
export function OrgsSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading your organizations" className="flex flex-col gap-6">
      <Skeleton className="h-8 w-1/3" />
      <ListSkeleton />
    </div>
  );
}

/** An admin section: rows of the list or table it is about to show. */
export function ListSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading section" className="flex flex-col gap-3">
      <Skeleton className="h-12 w-full" />
      <Skeleton className="h-12 w-full" />
      <Skeleton className="h-12 w-full" />
    </div>
  );
}

/** The event form: a title, then fields. */
export function FormSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading form" className="flex max-w-prose flex-col gap-4">
      <Skeleton className="h-8 w-1/3" />
      <Skeleton className="h-12 w-full" />
      <Skeleton className="h-12 w-full" />
      <Skeleton className="h-12 w-full" />
      {/* Roughly the five-line description box, at the form's width. */}
      <Skeleton className="aspect-4/1 w-full" />
    </div>
  );
}
