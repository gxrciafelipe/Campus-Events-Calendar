import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { EmptyState, ErrorState, Skeleton } from '../../components/ui';
import { EventForm, useEvent } from '../events';
import { useOrganizations } from './queries';

const BACK_LINK =
  'inline-flex min-h-12 items-center self-start text-body text-primary underline underline-offset-2';

/** The message a partly saved attempt left for the page it moved to. */
function noticeFrom(state: unknown): string | undefined {
  if (typeof state !== 'object' || state === null || !('notice' in state)) return undefined;
  return typeof state.notice === 'string' ? state.notice : undefined;
}

/** `/admin/events/new` creates an event; `/admin/events/:id` edits one. */
export function EventFormPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const organizations = useOrganizations();
  const event = useEvent(id);
  const editing = id !== undefined;

  const backToList = () => void navigate('/admin/events');
  const heading = editing ? 'Edit event' : 'New event';

  let body;
  if (organizations.isError || (editing && event.isError && event.error.kind !== 'not-found')) {
    body = (
      <ErrorState
        message={
          editing && event.isError ? "Couldn't load this event." : "Couldn't load organizations."
        }
        onRetry={() => {
          void organizations.refetch();
          if (editing) void event.refetch();
        }}
      />
    );
  } else if (editing && event.isError) {
    body = <EmptyState message="This event doesn't exist. It may have been deleted." />;
  } else if (organizations.isPending || (editing && event.isPending)) {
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
  } else {
    body = (
      <EventForm
        key={event.data?.id ?? 'new'}
        organizations={organizations.data
          .filter(({ is_archived }) => !is_archived)
          .map(({ id: organizationId, name }) => ({ id: organizationId, name }))}
        event={editing ? event.data : undefined}
        canDelete
        notice={noticeFrom(location.state)}
        onDone={backToList}
        onPartialCreate={(eventId, notice) =>
          void navigate(`/admin/events/${eventId}`, { replace: true, state: { notice } })
        }
      />
    );
  }

  return (
    <section aria-labelledby="event-form-heading" className="flex max-w-xl flex-col gap-6">
      <div className="flex flex-col gap-2">
        <Link to="/admin/events" className={BACK_LINK}>
          Back to events
        </Link>
        <h2 id="event-form-heading" className="text-section font-semibold">
          {heading}
        </h2>
      </div>
      {body}
    </section>
  );
}
