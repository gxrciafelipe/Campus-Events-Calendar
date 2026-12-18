import { Link, useNavigate, useParams } from 'react-router';
import { EmptyState, ErrorState } from '../../components/ui';
import { useSession } from '../auth';
import { EventForm } from '../events';
import { ORG_ACCESS_LOST_MESSAGE } from './messages';
import { useAccessibleOrganizations, useMemberships } from './queries';

const BACK_LINK =
  'inline-flex min-h-12 items-center self-start text-body text-primary underline underline-offset-2';

/** `/orgs/:orgId/events/new`: a new event for one of the member's organizations, with them as its first host. */
export function OrgEventNewPage() {
  const { orgId = '' } = useParams();
  const navigate = useNavigate();
  const session = useSession();
  const memberships = useAccessibleOrganizations();
  const own = useMemberships();
  const organization = memberships.data?.find((membership) => membership.id === orgId);
  const listPath = `/orgs/${orgId}/events`;

  let body;
  if (memberships.isError) {
    body = (
      <ErrorState
        message="Couldn't load your organizations."
        onRetry={() => {
          void memberships.refetch();
        }}
      />
    );
  } else if (!organization || own.isPending || session.status !== 'signed-in') {
    body = null;
  } else if (organization.is_archived) {
    body = <EmptyState message="This organization is archived, so it can't get new events." />;
  } else {
    body = (
      <EventForm
        fixedOrganization={{ id: organization.id, name: organization.name }}
        // Only members can host, so an admin who is not in this organization starts with no host.
        defaultHostIds={
          own.data?.some((membership) => membership.id === orgId) ? [session.user.id] : []
        }
        permissionMessage={ORG_ACCESS_LOST_MESSAGE}
        onDone={() => void navigate(listPath)}
        onPartialCreate={(eventId, notice) =>
          void navigate(`${listPath}/${eventId}`, { replace: true, state: { notice } })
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
          New event
        </h2>
      </div>
      {body}
    </section>
  );
}
