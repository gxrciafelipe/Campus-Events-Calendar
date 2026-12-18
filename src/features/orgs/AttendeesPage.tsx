import { useMemo } from 'react';
import type { ReactNode } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { CheckInLink } from '../attendance';
import { EmptyState, ErrorState, Field, Skeleton } from '../../components/ui';
import { useEvent } from '../events';
import { filterAttendees } from './filterAttendees';
import { useEventAttendees } from './useEventAttendees';

const BACK_LINK =
  'inline-flex min-h-12 items-center self-start text-body text-primary underline underline-offset-2';

interface AttendeesPageProps {
  /** Rendered when the event is not this organization's or the database refuses the list. Pass the not-found page. */
  notFound: ReactNode;
}

/**
 * `/orgs/:orgId/events/:eventId/attendees`: the people going to one event, in RSVP order, with a
 * search by name. The database decides who may see the names; a refusal reads as a missing page.
 */
export function AttendeesPage({ notFound }: AttendeesPageProps) {
  const { orgId = '', eventId = '' } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const search = searchParams.get('q') ?? '';
  const event = useEvent(eventId);
  const attendees = useEventAttendees(eventId);
  const visible = useMemo(
    () => (attendees.data ? filterAttendees(attendees.data, search) : []),
    [attendees.data, search],
  );
  const listPath = `/orgs/${orgId}/events`;

  // Another organization's event looks the same as one that does not exist.
  const missingEvent =
    (event.isError && event.error.kind === 'not-found') ||
    (event.data !== undefined && event.data.organization_id !== orgId);
  if (missingEvent || (attendees.isError && attendees.error.kind === 'permission')) {
    return <>{notFound}</>;
  }

  function retry() {
    if (event.isError) void event.refetch();
    if (attendees.isError) void attendees.refetch();
  }

  function handleSearch(value: string) {
    setSearchParams(value === '' ? {} : { q: value }, { replace: true });
  }

  let body: ReactNode;
  if (event.isError || attendees.isError) {
    body = <ErrorState message="Couldn't load who's going." onRetry={retry} />;
  } else if (event.isPending || attendees.isPending) {
    body = (
      <div
        role="status"
        aria-label="Loading attendees"
        aria-busy="true"
        className="flex flex-col gap-4"
      >
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-6 w-1/2" />
        <Skeleton className="h-6 w-1/3" />
        <Skeleton className="h-6 w-2/5" />
      </div>
    );
  } else if (attendees.data.length === 0) {
    body = <EmptyState message="Nobody has marked going yet" />;
  } else {
    const total = attendees.data.length;
    const filtered = search.trim() !== '';
    body = (
      <>
        <Field
          type="search"
          label="Search by name"
          value={search}
          autoComplete="off"
          onChange={(changeEvent) => handleSearch(changeEvent.target.value)}
        />
        <p
          aria-live="polite"
          aria-atomic="true"
          className="m-0 text-secondary text-text-muted tabular-nums"
        >
          {filtered ? `${visible.length} of ${total} going` : `${total} going`}
        </p>
        {visible.length === 0 ? (
          <EmptyState message="No one going has that name" />
        ) : (
          <ol className="m-0 flex list-none flex-col gap-2 p-0">
            {visible.map((attendee) => (
              <li key={attendee.user_id} className="text-body break-words">
                {attendee.display_name}
              </li>
            ))}
          </ol>
        )}
      </>
    );
  }

  return (
    <section aria-labelledby="attendees-heading" className="flex max-w-xl flex-col gap-6">
      <div className="flex flex-col gap-2">
        <Link to={listPath} className={BACK_LINK}>
          Back to events
        </Link>
        <h2 id="attendees-heading" className="text-section font-semibold text-balance">
          Who's going
        </h2>
        {event.data ? (
          <p className="m-0 text-body text-text-muted text-balance break-words">
            {event.data.title}
          </p>
        ) : null}
        {event.data ? <CheckInLink organizationId={orgId} event={event.data} /> : null}
      </div>
      {body}
    </section>
  );
}
