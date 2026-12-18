import { Link } from 'react-router';
import { formatLongDate, formatTimeRange } from '../../lib/dates';
import type { OrgEvent } from './types';

interface OrgEventRowProps {
  event: OrgEvent;
  organizationId: string;
  /** Past events read quieter than the ones still to come. */
  muted?: boolean;
}

/** One event of the organization: title, when and where, and a link to edit it. The group heading names its status; a cancelled title is also struck through. */
export function OrgEventRow({ event, organizationId, muted = false }: OrgEventRowProps) {
  const start = new Date(event.starts_at);
  const end = new Date(event.ends_at);
  const cancelled = event.status === 'cancelled';

  return (
    <li className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
      <div className="flex min-w-0 flex-col gap-1">
        <span
          className={[
            'text-body font-medium text-balance break-words',
            cancelled ? 'text-text-muted line-through' : muted ? 'text-text-muted' : '',
          ].join(' ')}
        >
          {event.title}
        </span>
        <span className="text-secondary text-text-muted tabular-nums">
          {formatLongDate(start)}, {formatTimeRange(start, end)}
        </span>
        <span className="text-secondary text-text-muted break-words">{event.location}</span>
      </div>
      <Link
        to={`/orgs/${organizationId}/events/${event.id}`}
        aria-label={`Edit ${event.title}`}
        className="inline-flex min-h-12 items-center justify-center rounded-control px-4 py-2 text-body font-medium text-primary hover:bg-bg-subtle active:opacity-80"
      >
        Edit
      </Link>
    </li>
  );
}
