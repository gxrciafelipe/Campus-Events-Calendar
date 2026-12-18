import { Plus } from 'lucide-react';
import { Link, useSearchParams } from 'react-router';
import { Button, EmptyState, ErrorState, Icon, SelectField, Skeleton } from '../../components/ui';
import { formatLongDate, formatTimeRange } from '../../lib/dates';
import { OrgLabel } from '../events';
import { EVENTS_PAGE_SIZE, useAdminEvents, useOrganizations } from './queries';
import { EVENT_STATUSES } from './types';
import type { AdminEvent, EventStatus } from './types';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const STATUS_NAMES: Record<EventStatus, string> = {
  draft: 'Draft',
  published: 'Published',
  cancelled: 'Cancelled',
};

function parsePage(value: string | null): number {
  const page = Number.parseInt(value ?? '', 10);
  return Number.isInteger(page) && page >= 1 ? page : 1;
}

function parseStatus(value: string | null): EventStatus | null {
  return EVENT_STATUSES.find((status) => status === value) ?? null;
}

const NEW_LINK =
  'inline-flex min-h-12 items-center justify-center gap-2 rounded-control bg-primary px-4 py-2 text-body font-semibold text-on-primary hover:opacity-90 active:opacity-80';

/** Every event, any status and organization. Organization, status and page live in the URL. */
export function EventsPage() {
  const [params, setParams] = useSearchParams();
  const orgParam = params.get('org');
  const organizationId = orgParam !== null && UUID.test(orgParam) ? orgParam : null;
  const status = parseStatus(params.get('status'));
  const page = parsePage(params.get('page'));

  const query = useAdminEvents({ organizationId, status, page });
  const organizations = useOrganizations();
  const filtered = organizationId !== null || status !== null;

  function setFilter(name: 'org' | 'status', value: string) {
    setParams((current) => {
      const next = new URLSearchParams(current);
      if (value === '') next.delete(name);
      else next.set(name, value);
      next.delete('page');
      return next;
    });
  }

  function goToPage(target: number) {
    setParams((current) => {
      const next = new URLSearchParams(current);
      if (target <= 1) next.delete('page');
      else next.set('page', String(target));
      return next;
    });
  }

  return (
    <section aria-labelledby="events-heading" className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h2 id="events-heading" className="text-section font-semibold">
          Events
        </h2>
        <Link to="/admin/events/new" className={NEW_LINK}>
          <Icon icon={Plus} />
          New event
        </Link>
      </div>

      <div className="flex flex-col gap-4 md:flex-row">
        <SelectField
          label="Organization"
          value={organizationId ?? ''}
          className="md:flex-1"
          onChange={(change) => setFilter('org', change.target.value)}
        >
          <option value="">All organizations</option>
          {(organizations.data ?? []).map((organization) => (
            <option key={organization.id} value={organization.id}>
              {organization.name}
            </option>
          ))}
        </SelectField>
        <SelectField
          label="Status"
          value={status ?? ''}
          className="md:flex-1"
          onChange={(change) => setFilter('status', change.target.value)}
        >
          <option value="">All statuses</option>
          {EVENT_STATUSES.map((value) => (
            <option key={value} value={value}>
              {STATUS_NAMES[value]}
            </option>
          ))}
        </SelectField>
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
      ) : query.data.events.length === 0 ? (
        <EmptyState
          message={
            query.data.total > 0
              ? 'There are no events on this page.'
              : filtered
                ? 'No events match these filters.'
                : 'No events yet. Create the first one.'
          }
        />
      ) : (
        <ul
          aria-busy={query.isPlaceholderData || undefined}
          className="m-0 flex list-none flex-col gap-4 p-0"
        >
          {query.data.events.map((event) => (
            <EventRow key={event.id} event={event} />
          ))}
        </ul>
      )}

      {query.data && query.data.total > EVENTS_PAGE_SIZE ? (
        <Pagination page={page} total={query.data.total} onChange={goToPage} />
      ) : null}
    </section>
  );
}

interface PaginationProps {
  page: number;
  total: number;
  onChange: (page: number) => void;
}

function Pagination({ page, total, onChange }: PaginationProps) {
  const pageCount = Math.ceil(total / EVENTS_PAGE_SIZE);

  return (
    <nav aria-label="Pages" className="flex flex-wrap items-center justify-between gap-4">
      <Button variant="secondary" disabled={page <= 1} onClick={() => onChange(page - 1)}>
        Previous
      </Button>
      <span className="text-secondary text-text-muted tabular-nums">
        Page {page} of {pageCount}
      </span>
      <Button variant="secondary" disabled={page >= pageCount} onClick={() => onChange(page + 1)}>
        Next
      </Button>
    </nav>
  );
}

function EventRow({ event }: { event: AdminEvent }) {
  const start = new Date(event.starts_at);
  const end = new Date(event.ends_at);
  const statusName = STATUS_NAMES[parseStatus(event.status) ?? 'draft'];

  return (
    <li className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
      <div className="flex min-w-0 flex-col gap-1">
        <span className="text-body font-medium text-balance break-words">{event.title}</span>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <OrgLabel organization={event.organization} />
          <span className="text-secondary text-text-muted">{statusName}</span>
        </div>
        <span className="text-secondary text-text-muted tabular-nums">
          {formatLongDate(start)}, {formatTimeRange(start, end)}
        </span>
        <span className="text-secondary text-text-muted break-words">{event.location}</span>
      </div>
      <Link
        to={`/admin/events/${event.id}`}
        aria-label={`Edit ${event.title}`}
        className="inline-flex min-h-12 items-center justify-center rounded-control px-4 py-2 text-body font-medium text-primary hover:bg-bg-subtle active:opacity-80"
      >
        Edit
      </Link>
    </li>
  );
}
