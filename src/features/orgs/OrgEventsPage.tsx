import { useId, useMemo } from 'react';
import { Link, useParams } from 'react-router';
import { EmptyState, ErrorState, Skeleton } from '../../components/ui';
import { OrgEventRow } from './OrgEventRow';
import { groupOrgEvents } from './groupOrgEvents';
import { useAccessibleOrganizations, useOrgEvents } from './queries';
import type { OrgEvent } from './types';

/** One organization's events in four groups. The route guard has already checked membership. */
export function OrgEventsPage() {
  const { orgId = '' } = useParams();
  const organization = useAccessibleOrganizations().data?.find(
    (membership) => membership.id === orgId,
  );
  const query = useOrgEvents(orgId);
  const groups = useMemo(
    () => (query.data ? groupOrgEvents(query.data, new Date()) : null),
    [query.data],
  );

  return (
    <section aria-labelledby="org-events-heading" className="flex flex-col gap-8">
      <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
        <h2 id="org-events-heading" className="text-section font-semibold text-balance">
          {organization?.name ?? 'Events'}
        </h2>
        {organization?.is_archived ? null : (
          <Link
            to={`/orgs/${orgId}/events/new`}
            className="inline-flex min-h-12 items-center justify-center self-start rounded-control bg-primary px-4 py-2 text-body font-semibold text-on-primary hover:opacity-90 active:opacity-80"
          >
            New event
          </Link>
        )}
      </div>

      {query.isPending ? (
        <div
          role="status"
          aria-label="Loading events"
          aria-busy="true"
          className="flex flex-col gap-4"
        >
          {[0, 1, 2].map((row) => (
            <div key={row} className="flex flex-col gap-1">
              <Skeleton className="h-6 w-1/2" />
              <Skeleton className="h-4 w-1/4" />
              <Skeleton className="h-4 w-1/3" />
            </div>
          ))}
        </div>
      ) : query.isError ? (
        <ErrorState
          message="Couldn't load events."
          onRetry={() => {
            void query.refetch();
          }}
        />
      ) : query.data.length === 0 || groups === null ? (
        <EmptyState message="No events yet. Create one." />
      ) : (
        <>
          <EventGroup title="Upcoming" events={groups.upcoming} organizationId={orgId} />
          <EventGroup title="Drafts" events={groups.drafts} organizationId={orgId} />
          <EventGroup title="Past" events={groups.past} organizationId={orgId} muted />
          <EventGroup title="Cancelled" events={groups.cancelled} organizationId={orgId} />
        </>
      )}
    </section>
  );
}

interface EventGroupProps {
  title: string;
  events: readonly OrgEvent[];
  organizationId: string;
  muted?: boolean;
}

/** A titled list of events; renders nothing when the group is empty. */
function EventGroup({ title, events, organizationId, muted }: EventGroupProps) {
  const headingId = useId();

  if (events.length === 0) {
    return null;
  }

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-4">
      <h3 id={headingId} className="text-body font-semibold">
        {title}
      </h3>
      <ul className="m-0 flex list-none flex-col gap-4 p-0">
        {events.map((event) => (
          <OrgEventRow key={event.id} event={event} organizationId={organizationId} muted={muted} />
        ))}
      </ul>
    </section>
  );
}
