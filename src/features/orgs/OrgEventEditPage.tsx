import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { EmptyState, ErrorState, Skeleton } from '../../components/ui';
import { EventForm, useEvent } from '../events';
import { ORG_ACCESS_LOST_MESSAGE } from './messages';
import { useAccessibleOrganizations } from './queries';

const BACK_LINK =
  'inline-flex min-h-12 items-center self-start text-body text-primary underline underline-offset-2';

/** The message a partly saved attempt left for the page it moved to. */
function noticeFrom(state: unknown): string | undefined {
  if (typeof state !== 'object' || state === null || !('notice' in state)) return undefined;
  return typeof state.notice === 'string' ? state.notice : undefined;
}

/**
 * `/orgs/:orgId/events/:eventId`: edit an event of the member's organization. The organization is
 * fixed and there is no delete: the database allows neither to a member.
 */
export function OrgEventEditPage() {
  const { orgId = '', eventId } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const memberships = useAccessibleOrganizations();
  const event = useEvent(eventId);
  const organization = memberships.data?.find((membership) => membership.id === orgId);
  const listPath = `/orgs/${orgId}/events`;

  let body;
  if (event.isError && event.error.kind !== 'not-found') {
    body = (
      <ErrorState
        message="Couldn't load this event."
        onRetry={() => {
          void event.refetch();
        }}
      />
    );
  } else if (memberships.isError) {
    body = (
      <ErrorState
        message="Couldn't load your organizations."
        onRetry={() => {
          void memberships.refetch();
        }}
      />
    );
  } else if (event.isPending || memberships.isPending) {
    body = (
      <div
        role="status"
        aria-label="Loading event"
        aria-busy="true"
        className="flex flex-col gap-4"
      >
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-12 w-full" />
      </div>
    );
  } else if (event.isError || !organization || event.data.organization_id !== organization.id) {
    // Also the answer for an event of another organization: the page says nothing about it.
    body = <EmptyState message="This event doesn't exist. It may have been deleted." />;
  } else {
    body = (
      <EventForm
        key={event.data.id}
        event={event.data}
        fixedOrganization={{ id: organization.id, name: organization.name }}
        permissionMessage={ORG_ACCESS_LOST_MESSAGE}
        notice={noticeFrom(location.state)}
        onDone={() => void navigate(listPath)}
        onPartialCreate={(createdId, notice) =>
          void navigate(`${listPath}/${createdId}`, { replace: true, state: { notice } })
        }
      />
    );
  }

  return (
    <section aria-labelledby="org-event-form-heading" className="flex max-w-xl flex-col gap-6">
      <div className="flex flex-col gap-2">
        <Link to={listPath} className={BACK_LINK}>
          Back to events
        </Link>
        <h2 id="org-event-form-heading" className="text-section font-semibold">
          Edit event
        </h2>
      </div>
      {body}
    </section>
  );
}
